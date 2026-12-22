/**
 * YMP Electric — the sound of a rejected login. Synthesised with the Web Audio
 * API (no audio file, so the CSP stays as it is) and a little different every
 * time. arm() goes in the submit handler: browsers allow audio only after a
 * user gesture. Without audio both calls do nothing, and neither ever throws.
 */
const VOLUME = 0.5;
const CURVE_POINTS = 240;
const MAX_WAIT_MS = 1000;          // audio that starts later than this is dropped

/** Pitch and loudness over time: a falling, wobbling tone that ends in a sputter. */
export function fartShape(random = Math.random) {
  const between = (a, b) => a + (b - a) * random();
  const duration = between(0.55, 0.85);
  const from = between(92, 110);
  const to = between(60, 68);
  const flutterFrom = between(20, 27);   // Hz, slowing down towards the end
  const flutterTo = between(9, 13);
  const pitch = new Float32Array(CURVE_POINTS);
  const gain = new Float32Array(CURVE_POINTS);
  let phase = Math.PI;                    // starts open
  let wobble = 0;
  let speed = 1;
  for (let i = 0; i < CURVE_POINTS; i++) {
    const p = i / (CURVE_POINTS - 1);
    if (i % 8 === 0) speed = between(0.55, 1.5);
    wobble += (between(-0.16, 0.16) - wobble) * 0.3;
    phase += 2 * Math.PI * (flutterFrom + (flutterTo - flutterFrom) * p) * speed * (duration / CURVE_POINTS);
    const closed = (0.5 + 0.5 * Math.cos(phase)) ** 2;
    const envelope = Math.min(1, p / 0.03) * Math.min(1, (1 - p) / 0.12) * (1 - 0.35 * p);
    pitch[i] = Math.min(115, Math.max(55, from * (to / from) ** p * (1 + wobble)));
    gain[i] = envelope * (1 - (0.4 + 0.55 * p) * closed);
  }
  return { duration, pitch, gain };
}

/** Builds and starts the sound on any AudioContext; returns its length in seconds. */
export function startFart(ctx, at = ctx.currentTime, random = Math.random) {
  const { duration, pitch, gain } = fartShape(random);
  const end = at + duration;

  const out = ctx.createGain();
  out.gain.value = 0;
  out.gain.setValueCurveAtTime(gain.map((g) => g * VOLUME), at, duration);
  out.connect(ctx.destination);

  const filter = (type, frequency, Q) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = Q;
    return node;
  };
  const level = (value) => {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
  };

  // the tone: a sawtooth and a slightly detuned square, muffled
  const muffle = filter('lowpass', 650 + 300 * random(), 3);
  muffle.connect(out);
  for (const [type, detune, volume] of [['sawtooth', 0, 0.55], ['square', 17, 0.2]]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueCurveAtTime(pitch, at, duration);
    osc.connect(level(volume)).connect(muffle);
    osc.start(at);
    osc.stop(end);
  }

  // the air: filtered noise under the same flutter
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 2 * random() - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.connect(filter('bandpass', 420 + 250 * random(), 1.1)).connect(level(0.35)).connect(out);
  noise.onended = () => out.disconnect();
  noise.start(at);
  noise.stop(end);
  return duration;
}

export function createFartPlayer(getAudioContext = () => globalThis.AudioContext || globalThis.webkitAudioContext) {
  let ctx = null;
  let ready = null;
  let endsAt = 0;
  return {
    /** Call inside the user's click / Enter, before any await. */
    arm() {
      try {
        const AudioCtx = getAudioContext();
        if (!AudioCtx) return;
        ctx ||= new AudioCtx();
        ready = ctx.state === 'running' ? null : Promise.resolve(ctx.resume()).catch(() => {});
      } catch { /* no audio */ }
    },
    /** Plays once; does nothing while the previous one is still sounding. */
    async play() {
      try {
        if (!ctx) return;
        const asked = Date.now();
        await ready;
        if (ctx.state !== 'running' || Date.now() - asked > MAX_WAIT_MS || ctx.currentTime < endsAt) return;
        const at = ctx.currentTime + 0.01;
        endsAt = at + startFart(ctx, at);
      } catch { /* no audio */ }
    },
  };
}
