// Zero-backend Online Multiplayer, Text Chat & WebRTC Voice Chat (via PeerJS)
// Optimized for mobile pass-to-WhatsApp switching, auto-reconnect, and auto-retry joining.

const ID_PREFIX = "ludo-together-room-";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const ICE_CONFIG = {
  iceCandidatePoolSize: 10,
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};

export function generateRoomCode(length = 4) {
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
    this.heartbeatTimer = null;
    this.cancelJoin = false;
    this.reconnectTimer = null;
    this.wakeLock = null;

    this.boundVisibility = () => this.handleVisibilityReturn();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.boundVisibility);
    }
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
        "Still loading online module — please check your internet and try again."
      );
    }
  }

  setStatus(text, kind = "info") {
    this.cb.onStatus?.(text, kind);
  }

  async requestWakeLock() {
    try {
      if ("wakeLock" in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request("screen");
        this.wakeLock.addEventListener("release", () => {
          this.wakeLock = null;
        });
      }
    } catch {
      // Ignore if unsupported or denied
    }
  }

  releaseWakeLock() {
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  handleVisibilityReturn() {
    if (document.visibilityState !== "visible") return;
    if (this.connected) {
      this.requestWakeLock();
    }
    // Mobile browsers often pause the PeerJS signaling socket when switching to WhatsApp
    if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
      try {
        this.peer.reconnect();
      } catch {
        // ignore
      }
    }
  }

  scheduleSignalingReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
        try {
          this.peer.reconnect();
        } catch {
          // ignore
        }
      }
    }, 1500);
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.conn && this.conn.open) {
        try {
          this.conn.send({ type: "__ping" });
        } catch {
          // ignore
        }
      }
    }, 6000);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  async createRoom(preferredCode = null) {
    this.disconnect();
    this.ensurePeerLoaded();

    const code = normalizeRoomCode(preferredCode) || generateRoomCode(4);
    this.roomCode = code;
    this.role = "host";
    const peerId = ID_PREFIX + code;

    this.setStatus("Creating your room…", "connecting");

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new window.Peer(peerId, {
        debug: 0,
        config: ICE_CONFIG,
      });
      this.peer = peer;

      const openTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.setStatus("Network is slow — tap Retry.", "error");
          reject(new Error("Timed out creating room. Please try again."));
        }
      }, 15000);

      peer.on("open", () => {
        clearTimeout(openTimeout);
        this.requestWakeLock();
        if (!settled) {
          settled = true;
          this.setStatus(`Ready! Share the link or code ${code}`, "waiting");
          resolve(code);
        }
      });

      peer.on("connection", (conn) => {
        // Replace stale closed connection cleanly
        if (this.conn && this.conn.open && this.conn.peer !== conn.peer) {
          conn.close();
          return;
        }
        this.setStatus("Partner found! Connecting…", "connecting");
        this.attachConnection(conn);
      });

      peer.on("call", (call) => {
        this.handleIncomingCall(call);
      });

      peer.on("disconnected", () => {
        if (!this.connected) {
          this.setStatus(`Waiting for partner • Code: ${code}`, "waiting");
        }
        this.scheduleSignalingReconnect();
      });

      peer.on("error", (err) => {
        clearTimeout(openTimeout);
        if (err.type === "unavailable-id" && !settled) {
          settled = true;
          this.createRoom(generateRoomCode(4)).then(resolve).catch(reject);
          return;
        }
        const msg =
          err.type === "network"
            ? "Connection lost — checking network…"
            : err.message || "Could not create room.";
        if (!settled) {
          settled = true;
          this.setStatus(msg, "error");
          reject(new Error(msg));
        } else if (err.type !== "peer-unavailable") {
          this.cb.onError?.(msg);
        }
      });
    });
  }

  async joinRoom(rawCode, { maxAttempts = 6 } = {}) {
    this.disconnect();
    this.ensurePeerLoaded();

    const code = normalizeRoomCode(rawCode);
    if (code.length < 3) {
      throw new Error("Please enter a valid room code.");
    }

    this.cancelJoin = false;
    this.roomCode = code;
    this.role = "guest";
    this.remotePeerId = ID_PREFIX + code;

    const peer = new window.Peer({
      debug: 0,
      config: ICE_CONFIG,
    });
    this.peer = peer;

    peer.on("call", (call) => {
      this.handleIncomingCall(call);
    });

    peer.on("disconnected", () => {
      this.scheduleSignalingReconnect();
    });

    // Wait for guest signaling socket to open
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Could not reach server. Try again.")), 12000);
      peer.once("open", () => {
        clearTimeout(t);
        resolve();
      });
      peer.once("error", (err) => {
        clearTimeout(t);
        reject(new Error(err.message || "Could not start connection."));
      });
    });

    // Auto-retry loop: seamlessly connects even if host briefly switched to WhatsApp
    let lastError = "Room not found yet.";
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.cancelJoin || !this.peer || this.peer.destroyed) {
        throw new Error("Cancelled joining.");
      }

      this.setStatus(
        attempt === 1
          ? `Connecting to room ${code}…`
          : `Looking for room ${code}… (try ${attempt}/${maxAttempts})`,
        "connecting"
      );

      try {
        await this.attemptDataConnect(peer, this.remotePeerId, 5200);
        this.requestWakeLock();
        return code;
      } catch (err) {
        lastError = err.message || lastError;
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }

    this.setStatus(`Couldn't find room ${code}. Ask your partner to open the game.`, "error");
    throw new Error(lastError);
  }

  attemptDataConnect(peer, remoteId, timeoutMs = 5200) {
    return new Promise((resolve, reject) => {
      let done = false;
      const conn = peer.connect(remoteId, {
        reliable: true,
        serialization: "json",
      });

      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          try {
            conn.close();
          } catch {
            // ignore
          }
          reject(new Error("Partner didn't respond yet."));
        }
      }, timeoutMs);

      const onPeerErr = (err) => {
        if (!done && err.type === "peer-unavailable") {
          done = true;
          clearTimeout(timer);
          peer.off("error", onPeerErr);
          reject(new Error("Room not active yet."));
        }
      };

      peer.on("error", onPeerErr);

      conn.once("open", () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        peer.off("error", onPeerErr);
        this.attachConnection(conn);
        resolve(conn);
      });

      conn.once("error", () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          peer.off("error", onPeerErr);
          reject(new Error("Connection attempt failed."));
        }
      });
    });
  }

  attachConnection(conn) {
    this.conn = conn;
    this.remotePeerId = conn.peer;

    // Attach data/close/error listeners FIRST so no early packets are ever missed
    conn.on("data", (payload) => {
      if (!payload || typeof payload !== "object") return;
      if (payload.type === "__ping") {
        this.send({ type: "__pong" });
        return;
      }
      if (payload.type === "__pong") return;
      this.cb.onData?.(payload);
    });

    conn.on("close", () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.stopHeartbeat();
      this.stopVoice();
      if (wasConnected) {
        this.setStatus("Partner disconnected", "error");
        this.cb.onClose?.();
      }
    });

    conn.on("error", () => {
      this.cb.onError?.("Connection hiccup — please check your network.");
    });

    const markOpen = () => {
      if (this.connected && this.conn === conn) return;
      this.connected = true;
      this.startHeartbeat();
      this.setStatus(`Connected • Room ${this.roomCode}`, "connected");
      this.cb.onOpen?.({ role: this.role, roomCode: this.roomCode });
    };

    if (conn.open) {
      markOpen();
    } else {
      conn.once("open", markOpen);
    }
  }

  send(payload) {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(payload);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  // ============================================================
  // WebRTC Voice Chat (smooth mobile-safe two-way audio)
  // ============================================================
  ensureRemoteAudio() {
    if (!this.remoteAudio) {
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.playsInline = true;
      audio.muted = false;
      audio.volume = 1.0;
      audio.setAttribute("playsinline", "");
      audio.setAttribute("webkit-playsinline", "");
      audio.style.display = "none";
      document.body.appendChild(audio);
      this.remoteAudio = audio;
    }
    return this.remoteAudio;
  }

  unlockAudioPlayback() {
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    if (this.remoteAudio && this.remoteStream && this.remoteAudio.paused) {
      this.remoteAudio.play().catch(() => {});
    }
  }

  getSilentAudioStream() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      const dest = this.audioCtx.createMediaStreamDestination();
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      gain.gain.value = 0; // completely silent placeholder track for seamless track swap
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      this.silentOsc = osc;
      return dest.stream;
    } catch {
      return null;
    }
  }

  async getMicStream() {
    if (this.localStream && this.localStream.getAudioTracks().some((t) => t.readyState === "live")) {
      return this.localStream;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Voice chat requires HTTPS or localhost.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: true },
        channelCount: 1,
      },
      video: false,
    });
    this.localStream = stream;
    this.micEnabled = true;
    this.startSpeakingMonitor("local", stream);
    return stream;
  }

  replaceOutgoingAudioTrack(newTrack) {
    const pc = this.mediaCall?.peerConnection;
    if (!pc || !pc.getSenders) return false;
    const sender = pc.getSenders().find((s) => s.track && s.track.kind === "audio");
    if (sender && typeof sender.replaceTrack === "function") {
      sender.replaceTrack(newTrack).catch(() => {});
      return true;
    }
    return false;
  }

  async toggleMic() {
    if (!this.connected) {
      throw new Error("Connect with your partner first to use voice chat.");
    }

    this.unlockAudioPlayback();

    if (!this.localStream || !this.localStream.getAudioTracks().some((t) => t.readyState === "live")) {
      const stream = await this.getMicStream();
      const audioTrack = stream.getAudioTracks()[0];
      this.voiceActive = true;

      // Smooth upgrade: swap mic track into existing call without dropping audio!
      if (this.mediaCall && this.mediaCall.open && this.replaceOutgoingAudioTrack(audioTrack)) {
        // seamlessly upgraded existing call
      } else {
        this.startCall(stream);
      }

      this.emitVoiceState();
      this.send({ type: "voice-status", active: true, muted: false });
      return { micOn: true };
    }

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
    const oldCall = this.mediaCall;
    const call = this.peer.call(this.remotePeerId, stream);
    this.attachMediaCall(call);
    if (oldCall) {
      setTimeout(() => {
        try {
          if (this.mediaCall !== oldCall) oldCall.close();
        } catch {
          // ignore
        }
      }, 300);
    }
  }

  async handleIncomingCall(call) {
    try {
      // Answer with live mic if active, or silent placeholder so future unmute is instant & drop-free
      const answerStream = this.localStream || this.getSilentAudioStream();
      if (answerStream) {
        call.answer(answerStream);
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
      // Ignore stale streams from replaced calls
      if (this.mediaCall !== call) return;
      this.remoteStream = remoteStream;
      const audio = this.ensureRemoteAudio();
      audio.srcObject = remoteStream;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          this.cb.onError?.("Tap anywhere on the screen to hear your partner's voice 🔊");
        });
      }
      this.startSpeakingMonitor("remote", remoteStream);
      this.emitVoiceState();
    });
    call.on("close", () => {
      // Guard against stale close events from a replaced call
      if (this.mediaCall !== call) return;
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
      this.vadSources = this.vadSources || {};
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      this.vadSources[who] = source;

      const data = new Uint8Array(analyser.fftSize);
      let isSpeaking = false;
      let lastLoudAt = 0;

      this.vadTimers[who] = setInterval(() => {
        if (who === "local" && !this.micEnabled) {
          if (isSpeaking) {
            isSpeaking = false;
            this.cb.onSpeaking?.("local", false);
          }
          return;
        }
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const now = Date.now();
        if (rms > 0.032) {
          lastLoudAt = now;
        }
        // Smooth hysteresis: instant ON, gentle 340ms hold before OFF
        const shouldSpeak = now - lastLoudAt < 340;
        if (shouldSpeak !== isSpeaking) {
          isSpeaking = shouldSpeak;
          this.cb.onSpeaking?.(who, isSpeaking);
        }
      }, 90);
    } catch {
      // Speaking indicator is optional
    }
  }

  stopSpeakingMonitor(who) {
    if (this.vadTimers[who]) {
      clearInterval(this.vadTimers[who]);
      this.vadTimers[who] = null;
    }
    if (this.vadSources && this.vadSources[who]) {
      try {
        this.vadSources[who].disconnect();
      } catch {
        // ignore
      }
      this.vadSources[who] = null;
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
    if (this.silentOsc) {
      try {
        this.silentOsc.stop();
      } catch {
        // ignore
      }
      this.silentOsc = null;
    }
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
    this.cancelJoin = true;
    this.stopHeartbeat();
    this.releaseWakeLock();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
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
