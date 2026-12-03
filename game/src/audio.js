// Sound: everything synthesised with WebAudio, no audio files. A sawtooth
// engine whose pitch follows speed, filtered noise for tyre skids, and short
// beeps for the start lights. Starts only after a user gesture.
export function makeAudio() {
  return {
    ctx: null,
    engine: null,
    engineGain: null,
    skidGain: null,
    skidSrc: null,
    muted: false,
    enabled: false,
  };
}

export function ensureAudio(audio) {
  if (audio.ctx) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return;
  }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    audio.ctx = ctx;

    // Engine: two detuned saws through a lowpass.
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc1.start();
    osc2.start();
    audio.engine = { osc1, osc2, filter };
    audio.engineGain = gain;

    // Skid: looped noise through a bandpass.
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1100;
    band.Q.value = 0.8;
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    src.connect(band);
    band.connect(skidGain);
    skidGain.connect(ctx.destination);
    src.start();
    audio.skidSrc = src;
    audio.skidGain = skidGain;
    audio.enabled = true;
  } catch {
    audio.enabled = false;
  }
}

export function updateAudio(audio, speedNorm, skidding, racing) {
  if (!audio.enabled || !audio.ctx) return;
  const t = audio.ctx.currentTime;
  const target = audio.muted || !racing ? 0 : 0.05 + speedNorm * 0.075;
  audio.engineGain.gain.setTargetAtTime(target, t, 0.08);
  const freq = 55 + speedNorm * 210;
  audio.engine.osc1.frequency.setTargetAtTime(freq, t, 0.06);
  audio.engine.osc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.06);
  audio.engine.filter.frequency.setTargetAtTime(500 + speedNorm * 2200, t, 0.1);
  const skidTarget = audio.muted || !skidding ? 0 : 0.11;
  audio.skidGain.gain.setTargetAtTime(skidTarget, t, 0.05);
}

export function beep(audio, freq, dur, when = 0) {
  if (!audio.enabled || !audio.ctx || audio.muted) return;
  try {
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + when;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  } catch {
    // Sound is garnish; never break the game for it.
  }
}
