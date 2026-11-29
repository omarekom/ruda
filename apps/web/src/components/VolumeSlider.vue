<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { audible, setVolume, sound, volume } from '../audio/sound';

/**
 * The pause menu's volume, in steps of 10%, drawn like a game's options slider: a sunken
 * track with the value written on it and a raised handle. Its own element instead of a native
 * range input, whose handle browsers place and size each their own way.
 */
const STEPS = 10;
/** Must match the handle's width in the style below. */
const HANDLE_PX = 24;
const { t } = useI18n();
const track = useTemplateRef<HTMLElement>('track');

const step = computed(() => (audible.value ? Math.round(volume.value * STEPS) : 0));
const label = computed(() =>
  step.value === 0 ? t('sound.volumeOff') : t('sound.volume', { percent: step.value * 10 }),
);
/** The handle's left edge: from the track's left edge at 0% to its right edge at 100%. */
const handleLeft = computed(() => `calc((100% - ${HANDLE_PX}px) * ${step.value / STEPS})`);

function setStep(next: number): void {
  const clamped = Math.max(0, Math.min(STEPS, next));
  if (clamped !== step.value) setVolume(clamped / STEPS);
}

/** The step under a pointer, with the handle's middle following it. */
function stepAt(clientX: number): number {
  const element = track.value;
  if (!element || element.clientWidth <= HANDLE_PX) return step.value;
  // The handle moves inside the border, so measure from the inner edge.
  const left = element.getBoundingClientRect().left + element.clientLeft;
  const fraction = (clientX - left - HANDLE_PX / 2) / (element.clientWidth - HANDLE_PX);
  return Math.round(fraction * STEPS);
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  track.value?.setPointerCapture(event.pointerId);
  setStep(stepAt(event.clientX));
}

function onPointerMove(event: PointerEvent): void {
  if (track.value?.hasPointerCapture(event.pointerId)) setStep(stepAt(event.clientX));
}

/** A click on letting go, so the player hears the new volume. */
function onPointerUp(event: PointerEvent): void {
  if (!track.value?.hasPointerCapture(event.pointerId)) return;
  track.value.releasePointerCapture(event.pointerId);
  sound.play('click');
}

const KEY_STEPS: Readonly<Record<string, (current: number) => number>> = {
  ArrowLeft: (current) => current - 1,
  ArrowRight: (current) => current + 1,
  Home: () => 0,
  End: () => STEPS,
};

function onKeyDown(event: KeyboardEvent): void {
  const next = KEY_STEPS[event.key];
  if (!next) return;
  event.preventDefault();
  setStep(next(step.value));
  sound.play('click');
}
</script>

<template>
  <div
    ref="track"
    class="volume"
    role="slider"
    tabindex="0"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="step * 10"
    :aria-valuetext="label"
    :aria-label="t('sound.slider')"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @keydown="onKeyDown"
  >
    <span class="handle" :style="{ left: handleLeft }" />
    <span class="text">{{ label }}</span>
  </div>
</template>

<style scoped>
/* The track: sunk into the menu, darker than a button, with the bevel turned inward. */
.volume {
  position: relative;
  padding: 8px;
  border: 3px solid #000;
  background: #2c2c2c;
  box-shadow:
    inset 3px 3px 0 #1a1a1a,
    inset -3px -3px 0 #444;
  color: #eee;
  font: 28px var(--font-retro);
  text-align: center;
  text-shadow: 2px 2px #333;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  touch-action: none;
}

.volume:focus {
  outline: none;
}

/* The handle: a slice of a raised button, as tall as the track. */
.handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 24px;
  box-sizing: border-box;
  border-right: 3px solid #000;
  border-left: 3px solid #000;
  background: #6f6f6f;
  box-shadow:
    inset -3px -3px 0 #444,
    inset 3px 3px 0 #a0a0a0;
}

.volume:hover .handle,
.volume:focus-visible .handle {
  background: #7b85c6;
  box-shadow:
    inset -3px -3px 0 #4a528a,
    inset 3px 3px 0 #a9b1ee;
}

/* Written over the handle, as on a game's options slider. */
.text {
  position: relative;
  pointer-events: none;
}
</style>
