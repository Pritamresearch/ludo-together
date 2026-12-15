// Zero-backend Online Multiplayer, Text Chat & WebRTC Voice Chat (via PeerJS)

const ID_PREFIX = "ludo-together-room-";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(length = 5) {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export function normalizeRoomCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

export class OnlineManager {
  constructor(callbacks = {}) {
    this.cb = callbacks; // { onStatus, onOpen, onClose, onData, onError, onVoiceState, onSpeaking }
    this.peer = null;
    this.conn = null;
    this.mediaCall = null;
    this.localStream = null;
    this.remoteStream = null;
    this.remoteAudio = null;
    this.roomCode = "";
    this.role = null; // "host" | "guest" | null
    this.remotePeerId = null;
    this.connected = false;
    this.micEnabled = false;
    this.voiceActive = false;
    this.vadTimers = { local: null, remote: null };
    this.audioCtx = null;
  }

  get myPlayerId() {
    if (this.role === "host") return 0;
    if (this.role === "guest") return 1;
    return null;
  }

  isOnline() {
    return this.role !== null && this.connected;
  }

  ensurePeerLoaded() {
    if (typeof window.Peer !== "function") {
      throw new Error(
        "Online library didn't load. Check your internet connection and refresh the page."
      );
    }
  }

  setStatus(text, kind = "info") {
    this.cb.onStatus?.(text, kind);
  }

  async createRoom(preferredCode = null) {
    this.disconnect();
    this.ensurePeerLoaded();

    const code = normalizeRoomCode(preferredCode) || generateRoomCode(5);
    this.roomCode = code;
    this.role = "host";
    const peerId = ID_PREFIX + code;

    this.setStatus("Creating room…", "connecting");

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new window.Peer(peerId, {
        debug: 0,
        config: {
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
          ],
        },
      });
      this.peer = peer;

      peer.on("open", () => {
        if (!settled) {
          settled = true;
          this.setStatus(`Waiting for partner • Code: ${code}`, "waiting");
          resolve(code);
        }
      });

      peer.on("connection", (conn) => {
        if (this.conn && this.conn.open) {
          conn.close();
          return;
        }
        this.attachConnection(conn);
      });

      peer.on("call", (call) => {
        this.handleIncomingCall(call);
      });

      peer.on("error", (err) => {
        const msg =
          err.type === "unavailable-id"
            ? "That room code is already in use. Trying another…"
            : err.message || "Could not create room.";
        if (!settled) {
          settled = true;
          if (err.type === "unavailable-id") {
            this.createRoom(generateRoomCode(5)).then(resolve).catch(reject);
            return;
          }
          this.setStatus(msg, "error");
          reject(new Error(msg));
        } else {
          this.cb.onError?.(msg);
        }
      });

      peer.on("disconnected", () => {
        if (this.connected) return;
        this.setStatus("Connection paused. Reconnecting…", "error");
      });
    });
  }

  async joinRoom(rawCode) {
    this.disconnect();
    this.ensurePeerLoaded();

    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      throw new Error("Please enter a valid room code.");
    }

    this.roomCode = code;
    this.role = "guest";
    this.remotePeerId = ID_PREFIX + code;
    this.setStatus(`Joining room ${code}…`, "connecting");

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new window.Peer({
        debug: 0,
        config: {
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
          ],
        },
      });
      this.peer = peer;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error("Room not found or timed out. Check the code and try again."));
        }
      }, 15000);

      peer.on("open", () => {
        const conn = peer.connect(this.remotePeerId, { reliable: true });
        this.attachConnection(conn, () => {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            resolve(code);
          }
        });
      });

      peer.on("call", (call) => {
        this.handleIncomingCall(call);
      });

      peer.on("error", (err) => {
        clearTimeout(timeout);
        const msg =
          err.type === "peer-unavailable"
            ? `Room "${code}" not found. Make sure your partner created it first.`
            : err.message || "Could not join room.";
        if (!settled) {
          settled = true;
          this.setStatus(msg, "error");
          reject(new Error(msg));
        } else {
          this.cb.onError?.(msg);
        }
      });
    });
  }

  attachConnection(conn, onOpenOnce = null) {
    this.conn = conn;
    this.remotePeerId = conn.peer;

    conn.on("open", () => {
      this.connected = true;
      this.setStatus(`Connected • Room ${this.roomCode}`, "connected");
      if (onOpenOnce) onOpenOnce();
      this.cb.onOpen?.({ role: this.role, roomCode: this.roomCode });
    });

    conn.on("data", (payload) => {
      if (payload && typeof payload === "object") {
        this.cb.onData?.(payload);
      }
    });

    conn.on("close", () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.stopVoice();
      if (wasConnected) {
        this.setStatus("Partner disconnected", "error");
        this.cb.onClose?.();
      }
    });

    conn.on("error", () => {
      this.cb.onError?.("Connection hiccup — please check your network.");
    });
  }

  send(payload) {
    if (this.conn && this.conn.open) {
      this.conn.send(payload);
      return true;
    }
    return false;
  }

  // ============================================================
  // WebRTC Voice Chat
  // ============================================================
  ensureRemoteAudio() {
    if (!this.remoteAudio) {
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.playsInline = true;
      audio.style.display = "none";
      document.body.appendChild(audio);
      this.remoteAudio = audio;
    }
    return this.remoteAudio;
  }

  async getMicStream() {
    if (this.localStream) return this.localStream;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Voice chat requires a secure HTTPS link or localhost.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    this.localStream = stream;
    this.micEnabled = true;
    this.startSpeakingMonitor("local", stream);
    return stream;
  }

  async toggleMic() {
    if (!this.connected) {
      throw new Error("Connect to a room first to use voice chat.");
    }

    // If voice call isn't started yet, acquire mic and call partner
    if (!this.localStream) {
      const stream = await this.getMicStream();
      this.voiceActive = true;
      this.startCall(stream);
      this.emitVoiceState();
      this.send({ type: "voice-status", active: true, muted: false });
      return { micOn: true };
    }

    // Already have stream: toggle track enabled
    this.micEnabled = !this.micEnabled;
    this.localStream.getAudioTracks().forEach((t) => {
      t.enabled = this.micEnabled;
    });
    if (!this.micEnabled) {
      this.cb.onSpeaking?.("local", false);
    }
    this.emitVoiceState();
    this.send({ type: "voice-status", active: true, muted: !this.micEnabled });
    return { micOn: this.micEnabled };
  }

  startCall(stream) {
    if (!this.peer || !this.remotePeerId) return;
    if (this.mediaCall) {
      try {
        this.mediaCall.close();
      } catch {
        // ignore
      }
    }
    const call = this.peer.call(this.remotePeerId, stream);
    this.attachMediaCall(call);
  }

  async handleIncomingCall(call) {
    try {
      // If local user hasn't turned on mic yet, answer receive-only first
      if (this.localStream) {
        call.answer(this.localStream);
      } else {
        call.answer();
      }
      this.attachMediaCall(call);
      this.voiceActive = true;
      this.emitVoiceState();
    } catch {
      this.cb.onError?.("Could not answer voice call.");
    }
  }

  attachMediaCall(call) {
    this.mediaCall = call;
    call.on("stream", (remoteStream) => {
      this.remoteStream = remoteStream;
      const audio = this.ensureRemoteAudio();
      audio.srcObject = remoteStream;
      audio.play().catch(() => {
        // Mobile autoplay fallback: user interaction will resume playback
      });
      this.startSpeakingMonitor("remote", remoteStream);
    });
    call.on("close", () => {
      this.stopSpeakingMonitor("remote");
      this.remoteStream = null;
      this.mediaCall = null;
      this.emitVoiceState();
    });
  }

  startSpeakingMonitor(who, stream) {
    this.stopSpeakingMonitor(who);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let wasSpeaking = false;

      this.vadTimers[who] = setInterval(() => {
        if (who === "local" && !this.micEnabled) {
          if (wasSpeaking) {
            wasSpeaking = false;
            this.cb.onSpeaking?.("local", false);
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const speaking = avg > 18;
        if (speaking !== wasSpeaking) {
          wasSpeaking = speaking;
          this.cb.onSpeaking?.(who, speaking);
        }
      }, 140);
    } catch {
      // Speaking indicator is optional
    }
  }

  stopSpeakingMonitor(who) {
    if (this.vadTimers[who]) {
      clearInterval(this.vadTimers[who]);
      this.vadTimers[who] = null;
    }
    this.cb.onSpeaking?.(who, false);
  }

  emitVoiceState() {
    this.cb.onVoiceState?.({
      voiceActive: this.voiceActive,
      micEnabled: this.micEnabled,
      hasRemoteAudio: Boolean(this.remoteStream),
    });
  }

  stopVoice() {
    this.stopSpeakingMonitor("local");
    this.stopSpeakingMonitor("remote");
    if (this.mediaCall) {
      try {
        this.mediaCall.close();
      } catch {
        // ignore
      }
      this.mediaCall = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.remoteStream = null;
    if (this.remoteAudio) {
      this.remoteAudio.srcObject = null;
    }
    this.micEnabled = false;
    this.voiceActive = false;
    this.emitVoiceState();
  }

  disconnect() {
    this.stopVoice();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.connected = false;
    this.role = null;
    this.roomCode = "";
    this.remotePeerId = null;
  }
}
