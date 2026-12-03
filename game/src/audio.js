// Petir Circuit v2 — synthesized sound, no audio files.
// Engine hum, skid hiss, boost whoosh, countdown beeps and a finish
// jingle, all built from oscillators and filtered noise at run time.
export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.engine = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
  }

  // Browsers only let audio start from a user gesture; call from one.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 55;
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 420;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      osc.connect(lp);
      lp.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      osc.start();
      this.engine = osc;
      const len = this.ctx.sampleRate * 0.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 900;
      bp.Q.value = 0.8;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0.0;
      noise.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.ctx.destination);
      noise.start();
    } catch (e) {
      this.ctx = null;
    }
  }

  // Called every frame while racing: engine pitch follows speed, skid
  // hiss follows drift.
  update(speed, topSpeed, drifting, racing) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rev = 0.35 + (Math.abs(speed) / Math.max(topSpeed, 1)) * 0.65;
    this.engine.frequency.setTargetAtTime(52 + rev * 165, t, 0.06);
    this.engineGain.gain.setTargetAtTime(racing ? 0.05 + rev * 0.05 : 0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting && racing ? 0.09 : 0, t, 0.08);
  }

  beep(freq, when, dur, vol) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = "square";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  countdown() {
    this.beep(620, 0, 0.16, 0.16);
    this.beep(620, 0.5, 0.16, 0.16);
    this.beep(620, 1.0, 0.16, 0.16);
    this.beep(1240, 1.5, 0.4, 0.2);
  }

  boost() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.35);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + 0.45);
  }

  finish() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this.beep(f, i * 0.14, 0.22, 0.16));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      if (this.skidGain) this.skidGain.gain.setTargetAtTime(0, t, 0.05);
    }
    return this.muted;
  }
}
