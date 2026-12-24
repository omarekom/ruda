import { renderVoices, type VoiceBank } from './voiceBank';
import type { SoundName } from './voices';

/** At most this many sounds ring at once; more are dropped instead of piling up into noise. */
const MAX_VOICES = 16;
/** The same sound is not started again sooner than this, in seconds. */
const MIN_REPEAT_S = 0.035;
/** How much each play's pitch varies, so repeated sounds do not rattle like a machine. */
const PITCH_JITTER = 0.04;
/**
 * Sounds asked for while audio is still starting (Firefox takes a moment after the first
 * gesture, and the sounds are rendered first) are played once it is ready, if they are at most this old, in ms; older ones are dropped.
 */
const STARTING_GRACE_MS = 400;
/** How many such sounds are kept meanwhile. */
const MAX_WAITING = 4;

export interface PlayOptions {
  /** Loudness relative to the sound's own, 1 by default. */
  readonly gain?: number;
  /** Stereo position from -1 (left) to 1 (right). */
  readonly pan?: number;
  /** Frequency multiplier. */
  readonly pitch?: number;
}

/** Something sounds can be played on; the game depends only on this. */
export interface SoundOutput {
  play(sound: SoundName, options?: PlayOptions): void;
}

/**
 * Plays the voices, rendered once into buffers, through one master volume and a compressor
 * that keeps busy moments from clipping. Browsers allow audio only after a user gesture, so the audio context
 * is made by `unlock`, called from one; until then every play is silent. A context that is
 * not running yet (or was suspended again) is resumed on every later gesture and play.
 */
export class SoundEngine implements SoundOutput {
  private audio: AudioContext | undefined;
  private master: GainNode | undefined;
  private bank: VoiceBank | undefined;
  /** Which rendering of each sound plays next; they take turns. */
  private readonly nextVariant = new Map<SoundName, number>();
  private level = 1;
  /** When each started sound ends, in the audio context's time. */
  private ringing: number[] = [];
  private readonly lastStarted = new Map<SoundName, number>();
  private waiting: { sound: SoundName; options: PlayOptions; at: number }[] = [];

  /** Master volume, 0 to 1. */
  set volume(volume: number) {
    this.level = volume;
    this.master?.gain.setTargetAtTime(volume, this.audio?.currentTime ?? 0, 0.02);
  }

  /** Creates or resumes the audio context; call it while handling a user gesture. */
  unlock(): void {
    if (!this.audio) this.create();
    this.resume();
  }

  play(sound: SoundName, options: PlayOptions = {}): void {
    if (!this.audio || this.level === 0) return;
    if (this.ready) {
      this.start(sound, options);
    } else {
      this.waiting = [...this.waiting, { sound, options, at: performance.now() }].slice(
        -MAX_WAITING,
      );
      this.resume();
    }
  }

  private get ready(): boolean {
    return this.audio?.state === 'running' && this.bank !== undefined;
  }

  private resume(): void {
    // Rejected outside a gesture; the next gesture or play tries again.
    if (this.audio && this.audio.state !== 'running') this.audio.resume().catch(() => undefined);
  }

  private playWaiting(): void {
    if (!this.ready) return;
    const now = performance.now();
    const waiting = this.waiting.filter(({ at }) => now - at <= STARTING_GRACE_MS);
    this.waiting = [];
    for (const { sound, options } of waiting) this.start(sound, options);
  }

  private start(sound: SoundName, { gain = 1, pan = 0, pitch = 1 }: PlayOptions): void {
    const { audio, master, bank } = this;
    const variants = bank?.get(sound);
    if (!audio || !master || !variants) return;
    const now = audio.currentTime;
    if (now - (this.lastStarted.get(sound) ?? -Infinity) < MIN_REPEAT_S) return;
    this.ringing = this.ringing.filter((end) => end > now);
    if (this.ringing.length >= MAX_VOICES) return;
    this.lastStarted.set(sound, now);
    const variant = this.nextVariant.get(sound) ?? 0;
    this.nextVariant.set(sound, (variant + 1) % variants.length);
    const buffer = variants[variant];
    if (!buffer) return;

    const level = audio.createGain();
    level.gain.value = gain;
    const panner = audio.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const rate = pitch * (1 + (Math.random() * 2 - 1) * PITCH_JITTER);
    source.playbackRate.value = rate;
    source.connect(level).connect(panner).connect(master);
    source.start(now);
    this.ringing.push(now + buffer.duration / rate);
  }

  private create(): void {
    let audio: AudioContext;
    try {
      audio = new AudioContext();
    } catch {
      // No Web Audio (or it is blocked): the game simply stays silent.
      return;
    }
    const compressor = audio.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 6;
    compressor.connect(audio.destination);
    const master = audio.createGain();
    master.gain.value = this.level;
    master.connect(compressor);
    this.audio = audio;
    this.master = master;
    audio.addEventListener('statechange', () => this.playWaiting());
    renderVoices(audio.sampleRate)
      .then((bank) => {
        this.bank = bank;
        this.playWaiting();
      })
      // Should rendering fail, the game stays silent, as it does without Web Audio.
      .catch((error: unknown) => console.error('Rendering the sounds failed', error));
  }
}
