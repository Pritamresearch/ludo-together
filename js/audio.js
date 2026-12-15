// Synthesized cozy Web Audio API sound effects (zero external dependencies)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  tone(freq, duration = 0.12, type = "sine", volume = 0.12, delay = 0, slideTo = null) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  diceRoll() {
    // Soft wooden clacks
    const pattern = [0, 0.06, 0.13, 0.21, 0.3, 0.4];
    pattern.forEach((d, i) => {
      const freq = 260 + Math.random() * 160;
      this.tone(freq, 0.045, "triangle", 0.08 + i * 0.006, d, freq * 0.55);
    });
  }

  hop(stepIndex = 0) {
    const scale = [392, 440, 494, 523.25, 587.33, 659.25];
    const freq = scale[stepIndex % scale.length];
    this.tone(freq, 0.09, "sine", 0.11, 0, freq * 1.12);
  }

  exitBase() {
    this.tone(440, 0.11, "sine", 0.12, 0);
    this.tone(554.37, 0.13, "sine", 0.12, 0.07);
    this.tone(659.25, 0.2, "triangle", 0.12, 0.14);
  }

  capture() {
    this.tone(520, 0.11, "triangle", 0.14, 0, 210);
    this.tone(360, 0.18, "sawtooth", 0.06, 0.09, 120);
    this.tone(660, 0.16, "sine", 0.1, 0.2, 880);
  }

  heart() {
    // Warm sparkling chord
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.tone(f, 0.32, "sine", 0.08, idx * 0.055);
    });
  }

  reachHome() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      this.tone(f, 0.28, "triangle", 0.09, idx * 0.06);
    });
  }

  win() {
    const melody = [
      { f: 523.25, d: 0.0 },
      { f: 659.25, d: 0.11 },
      { f: 783.99, d: 0.22 },
      { f: 1046.5, d: 0.34 },
      { f: 783.99, d: 0.48 },
      { f: 1046.5, d: 0.6 },
    ];
    melody.forEach((n, idx) => {
      this.tone(n.f, idx === melody.length - 1 ? 0.6 : 0.22, "triangle", 0.12, n.d);
    });
  }

  nope() {
    this.tone(240, 0.12, "sine", 0.09, 0, 180);
  }
}

export const sound = new SoundEngine();
