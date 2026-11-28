/**
 * Sound, synthesised at runtime with the Web Audio API.
 *
 * There are no audio files: effects are short oscillator and noise envelopes,
 * and the ambience is a slow two-voice drone with occasional bell notes. The
 * context is only created after a user gesture, as browsers require, and every
 * call is safe to make before that or where audio is unavailable.
 */

export type Sfx =
  | 'click'
  | 'confirm'
  | 'arrive'
  | 'good'
  | 'bad'
  | 'alert'
  | 'line'
  | 'engage'
  | 'discover';

const MUTE_KEY = 'starfall-dominion.muted';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
let bellTimer: number | undefined;

try {
  muted = window.localStorage.getItem(MUTE_KEY) === '1';
} catch {
  muted = false;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    window.localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    /* preference simply will not persist */
  }
  if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 0.5, ctx.currentTime, 0.05);
}

/** Create the audio graph. Call from a pointer or key handler. */
export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return;
  }
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    startAmbience();
  } catch {
    ctx = null;
    master = null;
  }
}

function tone(
  freq: number,
  start: number,
  length: number,
  volume: number,
  type: OscillatorType = 'sine',
  glideTo?: number,
): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + length + 0.05);
}

function noise(start: number, length: number, volume: number, cutoff: number): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime + start;
  const frames = Math.floor(ctx.sampleRate * length);
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, t);
  filter.frequency.exponentialRampToValueAtTime(60, t + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(filter).connect(gain).connect(master);
  src.start(t);
}

export function play(sfx: Sfx): void {
  if (!ctx || muted) return;
  switch (sfx) {
    case 'click':
      tone(880, 0, 0.05, 0.06, 'triangle');
      break;
    case 'line':
      tone(520, 0, 0.04, 0.035, 'sine');
      break;
    case 'confirm':
      tone(523, 0, 0.09, 0.09, 'triangle');
      tone(784, 0.07, 0.14, 0.09, 'triangle');
      break;
    case 'arrive':
      tone(659, 0, 0.5, 0.07);
      tone(988, 0.08, 0.6, 0.05);
      break;
    case 'good':
      tone(523, 0, 0.18, 0.08, 'triangle');
      tone(659, 0.1, 0.18, 0.08, 'triangle');
      tone(784, 0.2, 0.4, 0.09, 'triangle');
      break;
    case 'discover':
      tone(784, 0, 0.12, 0.05);
      tone(1175, 0.09, 0.3, 0.05);
      break;
    case 'bad':
      tone(330, 0, 0.25, 0.1, 'sawtooth', 160);
      break;
    case 'alert':
      tone(294, 0, 0.16, 0.09, 'square');
      tone(247, 0.2, 0.26, 0.09, 'square');
      break;
    case 'engage':
      noise(0, 0.9, 0.35, 1800);
      tone(70, 0, 0.8, 0.25, 'sawtooth', 38);
      noise(0.35, 0.6, 0.2, 900);
      break;
  }
}

/** Slow drone in open fifths with sparse bell notes over it. */
function startAmbience(): void {
  if (!ctx || !master) return;
  const bus = ctx.createGain();
  bus.gain.value = 0.11;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  bus.connect(filter).connect(master);

  for (const [freq, detune] of [
    [55, 0],
    [82.4, 4],
    [110, -5],
    [164.8, 3],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = freq < 100 ? 'sawtooth' : 'triangle';
    osc.frequency.value = freq;
    osc.detune.value = detune;
    const gain = ctx.createGain();
    gain.gain.value = freq < 100 ? 0.35 : 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.03 + freq / 4000;
    const depth = ctx.createGain();
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(gain.gain);
    osc.connect(gain).connect(bus);
    osc.start();
    lfo.start();
  }

  const scale = [440, 494, 587, 659, 784, 880, 988];
  let step = 0;
  const bell = (): void => {
    if (ctx && !muted && ctx.state === 'running') {
      const freq = scale[(step * 3 + (step % 4)) % scale.length] ?? 440;
      tone(freq, 0, 3.2, 0.022);
      tone(freq * 2, 0.02, 2.2, 0.008);
      step += 1;
    }
    bellTimer = window.setTimeout(bell, 5200 + ((step * 1700) % 6000));
  };
  window.clearTimeout(bellTimer);
  bellTimer = window.setTimeout(bell, 3000);
}
