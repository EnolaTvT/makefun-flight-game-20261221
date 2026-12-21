// Synthesized audio: engine, wind, ring chimes, thuds. No audio files.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620;
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.4;
    this.osc1.connect(lp); this.osc2.connect(g2); g2.connect(lp);
    lp.connect(this.engGain); this.engGain.connect(this.master);
    this.osc1.start(); this.osc2.start();

    // Wind: looping filtered noise, level follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; data[i] = last * 3.2; }
    this.windSrc = ctx.createBufferSource(); this.windSrc.buffer = buf; this.windSrc.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSrc.connect(bp); bp.connect(this.windGain); this.windGain.connect(this.master);
    this.windSrc.start();
  }

  update(throttle, speed, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 42 + throttle * 88;
    this.osc1.frequency.setTargetAtTime(rpm, t, 0.08);
    this.osc2.frequency.setTargetAtTime(rpm * 0.5 + 1.5, t, 0.08);
    this.engGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.11 : 0, t, 0.1);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.16, speed / 900) : 0, t, 0.15);
  }

  tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slide = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  chime(combo = 0) { // ring pass: rising pentatonic sparkle
    const base = [523.25, 587.33, 659.25, 783.99, 880][Math.min(combo, 4)];
    this.tone(base, 0.5, 'sine', 0.22);
    this.tone(base * 1.5, 0.6, 'sine', 0.14, 0.07);
    this.tone(base * 2, 0.7, 'triangle', 0.08, 0.14);
  }
  thud() { this.tone(68, 0.35, 'sine', 0.5, 0, -34); this.tone(140, 0.18, 'triangle', 0.2, 0, -70); }
  alarm() { this.tone(880, 0.14, 'square', 0.06); this.tone(880, 0.14, 'square', 0.06, 0.18); }
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.2, i * 0.13)); }
  click() { this.tone(660, 0.07, 'triangle', 0.12); }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
