export class Sfx {
  constructor() {
    const Ctor =
      typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    this.supported = Boolean(Ctor);
    this.Ctor = Ctor;
    this.ctx = null;
    this.master = null;
    this.enabled = true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.6 : 0, this.ctx.currentTime, 0.02);
    }
  }

  unlock() {
    if (!this.supported) return;
    try {
      if (!this.ctx) {
        this.ctx = new this.Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 0.6 : 0;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  suspend() {
    if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  #tone({ freq, dur = 0.2, type = 'sine', gain = 0.05, slideTo = null, when = 0 }) {
    if (!this.enabled || !this.ctx || !this.master) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(amp).connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  #noise({ dur = 0.25, gain = 0.08, when = 0 }) {
    if (!this.enabled || !this.ctx || !this.master) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const frames = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, this.ctx.currentTime + when);
    filter.frequency.exponentialRampToValueAtTime(240, this.ctx.currentTime + when + dur);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(gain, this.ctx.currentTime + when);
    amp.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + when + dur);
    source.connect(filter).connect(amp).connect(this.master);
    source.start(this.ctx.currentTime + when);
  }

  ui() {
    this.#tone({ freq: 760, dur: 0.055, type: 'triangle', gain: 0.035 });
  }

  tick() {
    this.#tone({ freq: 640, dur: 0.075, type: 'sine', gain: 0.05 });
  }

  start() {
    this.#tone({ freq: 180, slideTo: 520, dur: 0.28, type: 'triangle', gain: 0.06 });
    this.#tone({ freq: 660, dur: 0.18, type: 'sine', gain: 0.035, when: 0.08 });
  }

  gate() {
    this.#tone({ freq: 880, dur: 0.1, type: 'triangle', gain: 0.04 });
    this.#tone({ freq: 1174.66, dur: 0.09, type: 'sine', gain: 0.022, when: 0.02 });
  }

  stage() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
      this.#tone({
        freq,
        dur: 0.34,
        type: 'triangle',
        gain: 0.05,
        when: index * 0.075,
      });
    });
    this.#tone({ freq: 261.63, dur: 0.5, type: 'sine', gain: 0.045 });
  }

  crash() {
    this.#noise({ dur: 0.38, gain: 0.11 });
    this.#tone({ freq: 280, slideTo: 66, dur: 0.4, type: 'sawtooth', gain: 0.045 });
  }
}
