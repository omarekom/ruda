/**
 * The game's sounds, synthesized with Web Audio: short tones, small pieces of metal and
 * filtered noise bursts with quick envelopes, so they stay small and easy to tune in code.
 * The palette is "Mechanics": clicks, latches and sliding parts.
 */

/** Where and how a voice is played. */
export interface VoiceContext {
  readonly audio: BaseAudioContext;
  /** The node the voice plays into. */
  readonly out: AudioNode;
  /** When it starts, in the audio context's time. */
  readonly at: number;
  /** Frequency multiplier, for variation between plays. */
  readonly pitch: number;
  /** One second of white noise, shared by every voice. */
  readonly noise: AudioBuffer;
}

/** Plays a sound and returns how long it lasts, in seconds. */
export type Voice = (context: VoiceContext) => number;

interface ToneOptions {
  readonly wave: OscillatorType;
  readonly from: number;
  /** The frequency it glides to by the end; it stays at `from` without one. */
  readonly to?: number;
  readonly duration: number;
  readonly gain: number;
  /** Seconds after the voice's start. */
  readonly delay?: number;
  /** How long it takes to rise to full loudness, in seconds; a click by default. */
  readonly attack?: number;
}

interface NoiseOptions {
  readonly filter: BiquadFilterType;
  readonly from: number;
  readonly to?: number;
  readonly q?: number;
  readonly duration: number;
  readonly gain: number;
  readonly delay?: number;
  readonly attack?: number;
}

const CLICK_ATTACK_S = 0.004;

/** A quick rise and an exponential fall to silence, which reads as a hit or a click. */
function envelope(
  { audio, out }: VoiceContext,
  gain: number,
  start: number,
  duration: number,
  attack = CLICK_ATTACK_S,
): GainNode {
  const node = audio.createGain();
  node.gain.setValueAtTime(0.0001, start);
  node.gain.exponentialRampToValueAtTime(gain, start + Math.min(attack, duration / 3));
  node.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  node.connect(out);
  return node;
}

function tone(context: VoiceContext, options: ToneOptions): number {
  const { audio, at, pitch } = context;
  const start = at + (options.delay ?? 0);
  const oscillator = audio.createOscillator();
  oscillator.type = options.wave;
  oscillator.frequency.setValueAtTime(options.from * pitch, start);
  if (options.to !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(options.to * pitch, start + options.duration);
  }
  oscillator.connect(envelope(context, options.gain, start, options.duration, options.attack));
  oscillator.start(start);
  oscillator.stop(start + options.duration);
  return (options.delay ?? 0) + options.duration;
}

function noise(context: VoiceContext, options: NoiseOptions): number {
  const { audio, at, pitch } = context;
  const start = at + (options.delay ?? 0);
  const source = audio.createBufferSource();
  source.buffer = context.noise;
  // A random spot in the buffer, so repeated bursts do not sound identical.
  const offset = Math.random() * (context.noise.duration - options.duration);
  const filter = audio.createBiquadFilter();
  filter.type = options.filter;
  filter.Q.value = options.q ?? 1;
  filter.frequency.setValueAtTime(options.from * pitch, start);
  if (options.to !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(options.to * pitch, start + options.duration);
  }
  source
    .connect(filter)
    .connect(envelope(context, options.gain, start, options.duration, options.attack));
  source.start(start, offset, options.duration);
  return (options.delay ?? 0) + options.duration;
}

/** Plays every part together and lasts as long as the longest one. */
function layered(...parts: ((context: VoiceContext) => number)[]): Voice {
  return (context) => Math.max(...parts.map((part) => part(context)));
}

/** Inharmonic partials of a small piece of metal; higher ones die away sooner. */
const METAL_PARTIALS = [1, 1.47, 2.09, 2.56, 3.14];

function metal(
  context: VoiceContext,
  frequency: number,
  duration: number,
  gain: number,
  delay = 0,
): number {
  return Math.max(
    ...METAL_PARTIALS.map((ratio, i) =>
      tone(context, {
        wave: 'sine',
        from: frequency * ratio,
        duration: duration / (1 + i * 0.4),
        gain: gain / (1 + i),
        delay,
      }),
    ),
  );
}

/** A dull knock with no ring. */
function thud(context: VoiceContext, frequency: number, gain: number): number {
  return Math.max(
    noise(context, { filter: 'lowpass', from: frequency * 3, to: frequency, duration: 0.06, gain }),
    tone(context, {
      wave: 'sine',
      from: frequency,
      to: frequency * 0.6,
      duration: 0.07,
      gain: gain * 0.6,
    }),
  );
}

/** Short, sharp ticks, like a latch or a relay. */
function ticks(
  context: VoiceContext,
  delays: readonly number[],
  options: Omit<NoiseOptions, 'delay'>,
): number {
  return Math.max(...delays.map((delay) => noise(context, { ...options, delay })));
}

export const VOICES = {
  /** A block set down: a short metallic knock. */
  place: layered(
    (c) => metal(c, 320, 0.08, 0.2),
    (c) => noise(c, { filter: 'lowpass', from: 800, duration: 0.04, gain: 0.35 }),
  ),
  /** A flat component (wire, torch, lever…) set down: a smaller, lighter knock. */
  placeFlat: layered(
    (c) => metal(c, 430, 0.05, 0.13),
    (c) => noise(c, { filter: 'lowpass', from: 1100, duration: 0.03, gain: 0.25 }),
  ),
  /** A block broken: a rattle of cracks, without the knock of a block. */
  break: layered(
    (c) =>
      ticks(c, [0, 0.025, 0.05], { filter: 'highpass', from: 2000, duration: 0.02, gain: 0.35 }),
    (c) => noise(c, { filter: 'bandpass', from: 2600, to: 1600, q: 1, duration: 0.08, gain: 0.2 }),
  ),
  leverOn: layered(
    (c) => noise(c, { filter: 'highpass', from: 4000, duration: 0.008, gain: 0.5 }),
    (c) => metal(c, 1200, 0.05, 0.12, 0.005),
  ),
  leverOff: layered(
    (c) => noise(c, { filter: 'highpass', from: 3000, duration: 0.008, gain: 0.5 }),
    (c) => metal(c, 850, 0.05, 0.12, 0.005),
  ),
  buttonPress: layered(
    (c) => noise(c, { filter: 'bandpass', from: 2500, q: 4, duration: 0.012, gain: 0.6 }),
    (c) => metal(c, 700, 0.04, 0.08),
  ),
  /** A button popping back up once its time is over. */
  buttonRelease: (c) =>
    noise(c, { filter: 'bandpass', from: 3200, q: 4, duration: 0.01, gain: 0.4 }),
  /** A delayer's delay changed, like a relay; its pitch says the new delay. */
  delayer: (c) =>
    ticks(c, [0, 0.018], { filter: 'bandpass', from: 3500, q: 5, duration: 0.008, gain: 0.5 }),
  /** A heavy slide, with no knock at the end: the block is pushed, not set down. */
  pistonOut: layered(
    (c) =>
      noise(c, { filter: 'lowpass', from: 250, to: 700, duration: 0.2, gain: 0.45, attack: 0.03 }),
    (c) =>
      noise(c, {
        filter: 'bandpass',
        from: 900,
        to: 1400,
        q: 4,
        duration: 0.17,
        gain: 0.15,
        attack: 0.03,
      }),
  ),
  pistonIn: layered(
    (c) =>
      noise(c, { filter: 'lowpass', from: 700, to: 250, duration: 0.18, gain: 0.38, attack: 0.03 }),
    (c) =>
      noise(c, {
        filter: 'bandpass',
        from: 1400,
        to: 900,
        q: 4,
        duration: 0.15,
        gain: 0.12,
        attack: 0.03,
      }),
  ),
  /** A torch lighting: the "tick" of a clockwork, so a torch clock ticks and tocks. */
  torchOn: layered(
    (c) => noise(c, { filter: 'highpass', from: 5000, duration: 0.005, gain: 0.3 }),
    (c) => metal(c, 2200, 0.035, 0.12),
  ),
  /** A torch going out: the lower "tock". */
  torchOff: layered(
    (c) => noise(c, { filter: 'highpass', from: 4000, duration: 0.005, gain: 0.28 }),
    (c) => metal(c, 1500, 0.04, 0.12),
  ),
  /** A label written: a rubber stamp. */
  label: layered(
    (c) => thud(c, 160, 0.35),
    (c) => metal(c, 1500, 0.03, 0.05, 0.01),
  ),
  /** A button in a menu. */
  click: (c) => noise(c, { filter: 'bandpass', from: 2000, q: 3, duration: 0.012, gain: 0.35 }),
} as const satisfies Record<string, Voice>;

export type SoundName = keyof typeof VOICES;
