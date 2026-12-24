import { VOICES, type SoundName } from './voices';

/** Each sound is rendered this many times, with different noise, so repeats do not sound alike. */
const VARIANTS = 3;
/** The room each rendering gets, in seconds; every voice must fit. */
const SLOT_S = 0.25;

/** Every sound's renderings. */
export type VoiceBank = ReadonlyMap<SoundName, readonly AudioBuffer[]>;

/**
 * Renders every voice ahead of time, all in one offline pass, so playing a sound is just
 * playing a buffer: no graph is built per play, and an envelope cannot be cut short by a
 * start the clock has already passed (Firefox moves the audio clock in coarse steps).
 */
export async function renderVoices(sampleRate: number): Promise<VoiceBank> {
  const sounds = Object.keys(VOICES) as SoundName[];
  const audio = new OfflineAudioContext({
    numberOfChannels: 1,
    length: Math.ceil(sounds.length * VARIANTS * SLOT_S * sampleRate),
    sampleRate,
  });
  const noise = whiteNoise(sampleRate);
  const placed = sounds.flatMap((sound, i) =>
    Array.from({ length: VARIANTS }, (_, variant) => {
      const at = (i * VARIANTS + variant) * SLOT_S;
      const duration = VOICES[sound]({ audio, out: audio.destination, at, pitch: 1, noise });
      if (duration > SLOT_S) throw new Error(`The ${sound} sound is longer than ${SLOT_S} s`);
      return { sound, at, duration };
    }),
  );

  const rendered = (await audio.startRendering()).getChannelData(0);
  const bank = new Map<SoundName, AudioBuffer[]>();
  for (const { sound, at, duration } of placed) {
    const start = Math.round(at * sampleRate);
    const samples = rendered.subarray(start, start + Math.ceil(duration * sampleRate));
    const buffer = new AudioBuffer({ length: samples.length, sampleRate });
    buffer.copyToChannel(samples, 0);
    bank.set(sound, [...(bank.get(sound) ?? []), buffer]);
  }
  return bank;
}

/** One second of white noise. */
function whiteNoise(sampleRate: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: sampleRate, sampleRate });
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}
