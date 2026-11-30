<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  selectedType,
  type AreaCommandName,
  type EditMode,
  type HotbarSpan,
  type HotbarState,
} from '../game/hotbar';
import type { Notice } from '../game/notice';
import { focusHoveredButton, isArrowKey, moveFocus } from '../input/focusNavigation';
import GameControls from './GameControls.vue';
import GameHotbar from './GameHotbar.vue';
import PixelIcon from './PixelIcon.vue';
import SoundToggle from './SoundToggle.vue';
import ThemeToggle from './ThemeToggle.vue';
import VolumeSlider from './VolumeSlider.vue';

const NAME_SHOWN_MS = 1400;
const TOAST_SHOWN_MS = 1400;

const props = defineProps<{
  hotbar: HotbarState;
  notice: Notice | undefined;
  /** Whether another dialog has the keyboard; Escape then belongs to it. */
  blocked: boolean;
  debugOn: boolean;
  /** Lets the game use Esc first (dropping a selection); true if it did. */
  consumeEscape: () => boolean;
}>();
const emit = defineEmits<{
  menu: [open: boolean];
  mode: [mode: EditMode];
  /** A block slot of the hotbar was clicked. */
  slot: [index: number];
  command: [command: AreaCommandName];
  modules: [];
  debug: [];
  start: [];
  /** Where the hotbar lies over the canvas, whenever it changes. */
  hotbarSpan: [span: HotbarSpan];
}>();
const { t } = useI18n();

type Overlay = 'menu' | 'controls';
const overlay = ref<Overlay>();
const showName = ref(false);
/** What pops up above the hotbar: the held block, the mode switched to, or the command run. */
const nameText = ref('');
/** The latest notice; its text stays while it fades out. */
const toast = ref<{ text: string; warning: boolean; at: number }>();
const toastShown = ref(false);
let nameTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const menu = useTemplateRef<HTMLElement>('menu');
const hotbarPanel = useTemplateRef<InstanceType<typeof GameHotbar>>('hotbarPanel');
let hotbarObserver: ResizeObserver | undefined;

function reportHotbarSpan(): void {
  const element = hotbarPanel.value?.$el;
  if (!(element instanceof HTMLElement)) return;
  const { left, right, top } = element.getBoundingClientRect();
  const origin = element.offsetParent?.getBoundingClientRect();
  emit('hotbarSpan', {
    left: left - (origin?.left ?? 0),
    right: right - (origin?.left ?? 0),
    top: top - (origin?.top ?? 0),
  });
}

function menuButtons(): HTMLElement[] {
  return [...(menu.value?.querySelectorAll<HTMLElement>('button, [role="slider"]') ?? [])];
}

/** On the volume slider, left and right change the volume instead of moving the focus. */
function isSliderKey(event: KeyboardEvent): boolean {
  return (
    document.activeElement?.getAttribute('role') === 'slider' &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  );
}

// The menu takes the keyboard as soon as it opens.
watch(overlay, async (next) => {
  if (next !== 'menu') return;
  await nextTick();
  menuButtons()[0]?.focus();
});

function open(next: Overlay | undefined): void {
  overlay.value = next;
  emit('menu', next !== undefined);
}

function popName(text: string): void {
  nameText.value = text;
  showName.value = true;
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => (showName.value = false), NAME_SHOWN_MS);
}

// The name of the held block pops up briefly whenever the selection changes, and so do the
// mode switched to and the command run.
watch(
  () => props.hotbar.selected,
  () => popName(t(`blocks.${selectedType(props.hotbar)}`)),
);
watch(
  () => props.hotbar.mode,
  (mode) =>
    popName(mode === 'select' ? t('hotbar.selectMode') : t(`blocks.${selectedType(props.hotbar)}`)),
);
watch(
  () => props.hotbar.ran,
  (ran) => ran && popName(t(`hotbar.command.${ran.command}`)),
);

watch(
  () => props.notice,
  (notice) => {
    if (!notice) return;
    toast.value = {
      text: t(notice.key, notice.values ?? {}),
      warning: notice.warning ?? false,
      at: notice.at,
    };
    toastShown.value = true;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastShown.value = false), TOAST_SHOWN_MS);
  },
);

function onKeyDown(event: KeyboardEvent): void {
  if (props.blocked || overlay.value === 'controls') return;
  if (event.key === 'Escape') {
    if (overlay.value === undefined && props.consumeEscape()) return;
    open(overlay.value === undefined ? 'menu' : undefined);
  } else if (overlay.value === 'menu' && isArrowKey(event.key) && !isSliderKey(event)) {
    event.preventDefault();
    moveFocus(menuButtons(), event.key);
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  hotbarObserver = new ResizeObserver(reportHotbarSpan);
  if (hotbarPanel.value?.$el instanceof HTMLElement) hotbarObserver.observe(hotbarPanel.value.$el);
  window.addEventListener('resize', reportHotbarSpan);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', reportHotbarSpan);
  hotbarObserver?.disconnect();
  clearTimeout(nameTimer);
  clearTimeout(toastTimer);
});

function toggleDebug(): void {
  open(undefined);
  emit('debug');
}
</script>

<template>
  <div class="hud">
    <div class="corner">
      <button
        type="button"
        class="blocky-button icon-button"
        :data-tip="`${t('modules.open')} [E]`"
        :aria-label="t('modules.open')"
        @click="emit('modules')"
      >
        <PixelIcon name="module" />
      </button>
      <SoundToggle />
      <ThemeToggle />
      <button
        type="button"
        class="blocky-button icon-button"
        :data-tip="t('game.menu.open')"
        :aria-label="t('game.menu.open')"
        @click="open('menu')"
      >
        <PixelIcon name="menu" />
      </button>
    </div>

    <!-- Keyed by time, so the same message pressed again pops once more instead of just staying. -->
    <p
      :key="toast?.at"
      class="toast"
      :class="{ shown: toastShown, warning: toast?.warning }"
      role="status"
    >
      {{ toast?.text }}
    </p>
    <p v-if="hotbar.holding" class="hold-hint">
      {{ t(hotbar.holding === 'module' ? 'hotbar.holdModuleHint' : 'hotbar.holdHint') }}
    </p>
    <p class="block-name" :class="{ shown: showName }">{{ nameText }}</p>
    <GameHotbar
      ref="hotbarPanel"
      class="hotbar"
      :state="hotbar"
      @select="(index) => emit('slot', index)"
      @command="(command) => emit('command', command)"
      @mode="(mode) => emit('mode', mode)"
    />

    <div v-if="overlay === 'menu'" class="shade">
      <div
        ref="menu"
        class="menu"
        role="dialog"
        :aria-label="t('game.menu.title')"
        @pointerover="focusHoveredButton"
      >
        <h1>{{ t('game.menu.title') }}</h1>
        <button type="button" class="blocky-button" @click="open(undefined)">
          {{ t('game.menu.resume') }}
        </button>
        <div class="row">
          <button type="button" class="blocky-button" @click="open('controls')">
            {{ t('game.menu.controls') }}
          </button>
          <button type="button" class="blocky-button" @click="toggleDebug">
            {{ t(debugOn ? 'game.menu.debugOff' : 'game.menu.debugOn') }}
          </button>
        </div>
        <VolumeSlider />
        <button type="button" class="blocky-button" @click="emit('start')">
          {{ t('game.menu.startScreen') }}
        </button>
      </div>
    </div>

    <GameControls v-if="overlay === 'controls'" @done="open('menu')" />
  </div>
</template>

<style scoped>
.hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font-family: var(--font-retro);
}

.hud > * {
  pointer-events: auto;
}

.corner {
  position: absolute;
  top: 14px;
  right: 14px;
  display: flex;
  gap: 8px;
}

.hotbar {
  position: absolute;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%);
}

.block-name,
.toast {
  position: absolute;
  left: 50%;
  margin: 0;
  transform: translateX(-50%);
  opacity: 0;
  transition: opacity 0.4s;
  pointer-events: none;
}

.hold-hint {
  position: absolute;
  bottom: 128px;
  left: 50%;
  margin: 0;
  padding: 0 10px;
  background: rgba(20, 20, 24, 0.75);
  color: #fff;
  font-size: 24px;
  text-shadow: 2px 2px #000;
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.block-name {
  bottom: 86px;
  color: #fff;
  font: 30px var(--font-pixel);
  text-shadow: 3px 3px #000;
}

/* On a dark plate, so it reads over any part of the world, light or dark. */
.toast {
  top: 70px;
  padding: 2px 14px;
  border: 3px solid #000;
  background: rgba(20, 20, 24, 0.88);
  box-shadow: inset 0 0 0 2px #555;
  color: #8f8;
  font-size: 30px;
  text-shadow: 2px 2px #000;
  white-space: nowrap;
}

.toast.warning {
  color: #ffb74d;
}

.toast.shown {
  animation: toast-pop 0.18s ease-out;
}

@keyframes toast-pop {
  from {
    transform: translateX(-50%) scale(1.2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .toast.shown {
    animation: none;
  }
}

.shown {
  opacity: 1;
}

.shade {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.6);
}

.menu {
  display: grid;
  gap: 10px;
  width: min(480px, 90vw);
  text-align: center;
}

.menu h1 {
  margin: 0 0 12px;
  color: #fff;
  font: 40px var(--font-pixel);
  text-shadow: 3px 3px #000;
}

.menu .blocky-button {
  padding: 8px;
}

.row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
</style>
