import { computed, ref, watchEffect } from 'vue';
import { readPreferences, writePreference } from '../preferences';
import { SoundEngine } from './soundEngine';

export const DEFAULT_VOLUME = 0.7;

/** The one sound output of the app. */
export const sound = new SoundEngine();

const stored = readPreferences();
/** The volume set on the slider, 0 to 1; kept while muted. */
export const volume = ref(stored.volume ?? DEFAULT_VOLUME);
export const muted = ref(stored.muted);
/** Whether anything is heard: not muted and the volume above zero. */
export const audible = computed(() => !muted.value && volume.value > 0);

watchEffect(() => (sound.volume = audible.value ? volume.value : 0));

/** Sets the volume from the slider; moving it also unmutes. */
export function setVolume(next: number): void {
  volume.value = next;
  muted.value = false;
  writePreference('volume', next === DEFAULT_VOLUME ? undefined : next);
  writePreference('muted', false);
}

/** Mutes or unmutes; unmuting a volume of zero brings it back to the default. */
export function toggleMute(): void {
  if (audible.value) {
    muted.value = true;
    writePreference('muted', true);
  } else if (volume.value === 0) {
    setVolume(DEFAULT_VOLUME);
  } else {
    muted.value = false;
    writePreference('muted', false);
  }
}

/**
 * Starts audio on the first gesture, as browsers require, and gives every button a click.
 * Clicks on the world's canvas make their own sounds.
 */
export function installSound(target: Window = window): void {
  const unlock = (): void => sound.unlock();
  // Browsers differ in which events let audio start, so every kind of gesture tries.
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'keyup', 'touchend']) {
    target.addEventListener(type, unlock, { capture: true });
  }
  target.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button:not(:disabled)')) {
      sound.play('click');
    }
  });
}
