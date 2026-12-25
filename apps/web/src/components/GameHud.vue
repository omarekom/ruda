<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  actionBarShown,
  hotbarIcon,
  selectedType,
  type AreaCommandName,
  type HotbarSpan,
  type HotbarState,
} from '../game/hotbar';
import { fullscreen, installed } from '../fullscreen';
import { noticeShownMs, type Notice } from '../game/notice';
import { drawerDrag } from '../input/drawerDrag';
import { focusHoveredButton, isArrowKey, moveFocus } from '../input/focusNavigation';
import { phoneUi, sideUi, touchUi } from '../input/touchUi';
import { readPreferences, writePreference } from '../preferences';
import type { Insets } from '../renderer/camera';
import { workshopSkin } from '../renderer/skins/workshop';
import ActionBar from './ActionBar.vue';
import BlockIcon from './BlockIcon.vue';
import GameControls from './GameControls.vue';
import GameHotbar from './GameHotbar.vue';
import PixelIcon from './PixelIcon.vue';
import SoundToggle from './SoundToggle.vue';
import ThemeToggle from './ThemeToggle.vue';
import VolumeSlider from './VolumeSlider.vue';

const NAME_SHOWN_MS = 1400;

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
  /** A block slot of the hotbar was clicked. */
  slot: [index: number];
  /** The hotbar's Select slot (touch only) was tapped. */
  selectArea: [];
  command: [command: AreaCommandName];
  /** The action bar's Deselect or Let go was clicked. */
  cancel: [];
  modules: [];
  debug: [];
  start: [];
  /** The buttons that stand in for keys on touch screens. */
  labelTool: [];
  undo: [];
  redo: [];
  save: [];
  fitAll: [];
  fullscreen: [];
  /** Where the hotbar lies over the canvas, whenever it changes. */
  hotbarSpan: [span: HotbarSpan];
  /** How much of each edge of the canvas the interface covers, whenever it changes. */
  covered: [insets: Insets];
}>();
const { t } = useI18n();

type Overlay = 'menu' | 'controls';
const overlay = ref<Overlay>();
const showName = ref(false);
/** The name of the held block, popping up above the hotbar. */
const nameText = ref('');
/** The latest notice; its text stays while it fades out. */
const toast = ref<{ text: string; warning: boolean; at: number }>();
const toastShown = ref(false);
let nameTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const menu = useTemplateRef<HTMLElement>('menu');
const hud = useTemplateRef<HTMLElement>('hud');
const corner = useTemplateRef<HTMLElement>('corner');
/** Holds the hotbar and the action bar in its place, and stays put while they slide. */
const dock = useTemplateRef<HTMLElement>('dock');
let layoutObserver: ResizeObserver | undefined;
const hotbarBar = useTemplateRef<{ $el: HTMLElement }>('hotbarBar');
const actionBar = useTemplateRef<{ $el: HTMLElement }>('actionBar');
/**
 * How far the bar in view reaches from the screen's edge (CSS px): its height, or its width on
 * a phone on its side. The drawer's ear sits on it, and closing slides it this far.
 */
const barSize = ref(0);
let barObserver: ResizeObserver | undefined;

function measureBar(): void {
  const bar = (actionBarShown(props.hotbar) ? actionBar.value : hotbarBar.value)?.$el;
  barSize.value = (sideUi.value ? bar?.offsetWidth : bar?.offsetHeight) ?? 0;
}

/**
 * On a phone the corner's buttons are a strip along the top edge (the right one on its side),
 * which stays until the player folds it away (it holds undo and redo, which are often pressed a
 * few times in a row). Whether it is folded is remembered.
 */
const toolsHidden = ref(readPreferences().toolsHidden);

function setToolsHidden(hidden: boolean): void {
  toolsHidden.value = hidden;
  writePreference('toolsHidden', hidden);
}

/**
 * The strip is folded by tapping its ear; for those who reach for it, it can also be dragged
 * like the hotbar's drawer. How far from open it is while a finger drags it:
 */
const stripDragOffset = ref<number>();
const stripDrag = drawerDrag({
  edge: () => (sideUi.value ? 'right' : 'top'),
  travel: () => (sideUi.value ? corner.value?.offsetWidth : corner.value?.offsetHeight) ?? 0,
  isOpen: () => !toolsHidden.value,
  onDrag: (offset) => (stripDragOffset.value = offset),
  onRelease: (open) => {
    stripDragOffset.value = undefined;
    setToolsHidden(!open);
  },
});

function onStripDown(event: PointerEvent): void {
  if (phoneUi.value) stripDrag.down(event);
}

/**
 * On a phone the hotbar is a drawer along the bottom edge (the left one on its side), which a
 * finger can grab and slide out of the way and back.
 */
const drawerOpen = ref(true);
/** How far from open the drawer is while a finger drags it. */
const dragOffset = ref<number>();
const drag = drawerDrag({
  edge: () => (sideUi.value ? 'left' : 'bottom'),
  travel: () => barSize.value,
  isOpen: () => drawerOpen.value,
  onDrag: (offset) => (dragOffset.value = offset),
  onRelease: (open) => {
    dragOffset.value = undefined;
    drawerOpen.value = open;
  },
});

/**
 * With a paste or a module in hand the drawer cannot be put away: Place is needed to go on, and
 * folding it would move the paste, which waits in the middle of the clear part of the view.
 */
const drawerLocked = computed(() => props.hotbar.holding !== undefined);

function onDrawerDown(event: PointerEvent): void {
  if (phoneUi.value && !drawerLocked.value) drag.down(event);
}

/** Tells the game where the interface lies over the world. */
function reportLayout(): void {
  const view = hud.value?.getBoundingClientRect();
  const bar = dock.value?.getBoundingClientRect();
  if (!view || !bar) return;
  emit('hotbarSpan', {
    left: bar.left - view.left,
    right: bar.right - view.left,
    top: bar.top - view.top,
  });
  const strip = phoneUi.value && !toolsHidden.value ? corner.value : undefined;
  // On a phone the drawer holds whichever bar is in view; the dock's own box is the hotbar's.
  const drawer = phoneUi.value && drawerOpen.value ? barSize.value : 0;
  emit('covered', {
    top: strip && !sideUi.value ? strip.offsetHeight : 0,
    right: strip && sideUi.value ? strip.offsetWidth : 0,
    bottom: sideUi.value ? 0 : phoneUi.value ? drawer : Math.max(0, view.bottom - bar.top),
    left: sideUi.value ? drawer : 0,
  });
}

watch([barSize, drawerOpen], reportLayout);

watch([toolsHidden, sideUi, phoneUi], async () => {
  await nextTick();
  measureBar();
  reportLayout();
});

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

// The name of the held block pops up briefly whenever another one is chosen.
watch(
  () => props.hotbar.selected,
  () => popName(t(`blocks.${selectedType(props.hotbar)}`)),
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
    toastTimer = setTimeout(() => (toastShown.value = false), noticeShownMs(toast.value.text));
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
  // Border boxes: turning a phone changes the safe areas in the padding, often only after the
  // content has been laid out anew, and a content box would not see that.
  const box = { box: 'border-box' } as const;
  layoutObserver = new ResizeObserver(reportLayout);
  for (const element of [dock.value, corner.value]) {
    if (element) layoutObserver.observe(element, box);
  }
  barObserver = new ResizeObserver(measureBar);
  for (const bar of [hotbarBar.value, actionBar.value]) if (bar) barObserver.observe(bar.$el, box);
  window.addEventListener('resize', reportLayout);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', reportLayout);
  drag.stop();
  stripDrag.stop();
  layoutObserver?.disconnect();
  barObserver?.disconnect();
  clearTimeout(nameTimer);
  clearTimeout(toastTimer);
});

function toggleDebug(): void {
  open(undefined);
  emit('debug');
}

function fitAll(): void {
  open(undefined);
  emit('fitAll');
}

// The action bar is needed to go on with a selection or a paste, so it is never left hidden.
watch(
  () => actionBarShown(props.hotbar),
  (shown) => {
    if (shown) drawerOpen.value = true;
    measureBar();
  },
);

// A paste taken while a selection's bar was put away brings it back too.
watch(drawerLocked, (locked) => {
  if (locked) drawerOpen.value = true;
});
</script>

<template>
  <div
    ref="hud"
    class="hud"
    :class="{
      side: sideUi,
      'tools-hidden': phoneUi && toolsHidden,
      'strip-dragged': stripDragOffset !== undefined,
    }"
    :style="{ '--strip-drag': `${stripDragOffset ?? 0}px` }"
  >
    <!-- On a phone everything here is a strip along the top edge (the right one on its side),
         folded away and back by the ear hanging from its middle. -->
    <div
      ref="corner"
      class="corner"
      :class="{ strip: phoneUi, closed: phoneUi && toolsHidden }"
      :inert="phoneUi && toolsHidden"
      @pointerdown="onStripDown"
      @click.capture="stripDrag.click"
      @transitionend.self="reportLayout"
    >
      <template v-if="touchUi">
        <button
          type="button"
          class="blocky-button icon-button"
          :aria-label="t('game.history.undo')"
          @click="emit('undo')"
        >
          <PixelIcon name="undo" />
        </button>
        <button
          type="button"
          class="blocky-button icon-button history-end"
          :aria-label="t('game.history.redo')"
          @click="emit('redo')"
        >
          <PixelIcon name="redo" />
        </button>
        <button
          type="button"
          class="blocky-button icon-button"
          :class="{ pressed: hotbar.labelArmed }"
          :aria-label="t('game.label.tool')"
          :aria-pressed="hotbar.labelArmed"
          @click="emit('labelTool')"
        >
          <PixelIcon name="label" />
        </button>
      </template>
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
    <button
      v-if="phoneUi"
      type="button"
      class="top-ear blocky-panel"
      :class="{ closed: toolsHidden }"
      :aria-label="t(toolsHidden ? 'game.tools.show' : 'game.tools.hide')"
      :aria-expanded="!toolsHidden"
      @pointerdown="onStripDown"
      @click.capture="stripDrag.click"
      @click="setToolsHidden(!toolsHidden)"
    >
      <PixelIcon class="toggle-icon" name="more" />
    </button>

    <!-- Keyed by time, so the same message pressed again pops once more instead of just staying. -->
    <p
      :key="toast?.at"
      class="toast"
      :class="{
        shown: toastShown,
        warning: toast?.warning,
        low: phoneUi && !sideUi && !toolsHidden,
      }"
      role="status"
    >
      {{ toast?.text }}
    </p>
    <p
      class="block-name"
      :class="{
        shown: showName && !actionBarShown(hotbar),
        phone: phoneUi,
        low: phoneUi && !sideUi && !drawerOpen,
      }"
    >
      {{ nameText }}
    </p>
    <!-- While an area is selected or something is in hand, the hotbar slides down out of view
         and the action bar, with only what can be done now, settles in its place from above. -->
    <div
      ref="dock"
      class="dock"
      :class="{
        drawer: phoneUi,
        closed: phoneUi && !drawerOpen,
        dragged: dragOffset !== undefined,
        locked: drawerLocked,
      }"
      :style="{
        '--bar-size': `${barSize}px`,
        '--drawer-offset': `${dragOffset ?? (drawerOpen ? 0 : barSize)}px`,
      }"
      @pointerdown="onDrawerDown"
      @click.capture="drag.click"
      @transitionend.self="reportLayout"
    >
      <button
        v-if="phoneUi"
        type="button"
        class="ear blocky-panel"
        :aria-label="t(drawerOpen ? 'hotbar.hide' : 'hotbar.show')"
        :aria-expanded="drawerOpen"
        :disabled="drawerLocked"
        @click="drawerOpen = !drawerOpen"
      >
        <span class="grip" />
        <!-- What is in hand slides out of the ear as the drawer closes, and back in. -->
        <span class="held">
          <span class="held-inner">
            <PixelIcon v-if="actionBarShown(hotbar)" class="ear-icon" name="select" />
            <BlockIcon
              v-else
              :block="hotbarIcon(selectedType(hotbar), hotbar.facing)"
              :skin="workshopSkin"
              :size="26"
            />
          </span>
        </span>
      </button>
      <GameHotbar
        ref="hotbarBar"
        class="docked"
        :class="{ away: actionBarShown(hotbar) }"
        :state="hotbar"
        :inert="actionBarShown(hotbar)"
        :aria-hidden="actionBarShown(hotbar)"
        @select="(index) => emit('slot', index)"
        @select-area="emit('selectArea')"
      />
      <ActionBar
        ref="actionBar"
        class="docked action-bar"
        :class="{ away: !actionBarShown(hotbar) }"
        :state="hotbar"
        :inert="!actionBarShown(hotbar)"
        :aria-hidden="!actionBarShown(hotbar)"
        @command="(command) => emit('command', command)"
        @cancel="emit('cancel')"
      />
    </div>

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
        <!-- Debug mode is not made for touch screens yet, so they offer the full screen there
             instead: a mouse and a keyboard have the browser's own (F11). -->
        <div class="row" :class="{ single: touchUi && installed }">
          <button type="button" class="blocky-button" @click="open('controls')">
            {{ t('game.menu.controls') }}
          </button>
          <button v-if="!touchUi" type="button" class="blocky-button" @click="toggleDebug">
            {{ t(debugOn ? 'game.menu.debugOff' : 'game.menu.debugOn') }}
          </button>
          <button
            v-else-if="!installed"
            type="button"
            class="blocky-button"
            @click="emit('fullscreen')"
          >
            {{ t(fullscreen ? 'game.menu.fullscreenOff' : 'game.menu.fullscreenOn') }}
          </button>
        </div>
        <VolumeSlider />
        <!-- Touch screens have no Ctrl+S or Shift+F, so the menu offers them. -->
        <div v-if="touchUi" class="row">
          <button type="button" class="blocky-button" @click="emit('save')">
            {{ t('game.menu.save') }}
          </button>
          <button type="button" class="blocky-button" @click="fitAll">
            {{ t('game.menu.fitAll') }}
          </button>
        </div>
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
  /* How the drawers slide: the hotbar's and, on a phone, the strip of buttons. */
  --strip-motion: 0.38s cubic-bezier(0.45, 0, 0.15, 1);
  /* The phone's strip of buttons: a button with padding on both sides, and a border. */
  --strip-depth: calc(46px + 2 * 8px + 3px);
  --top-strip-height: calc(var(--strip-depth) + var(--safe-top));
  --side-strip-width: calc(var(--strip-depth) + var(--safe-right));
  /* How far the strip has slid out of view: all the way once folded, or under a finger. */
  --strip-offset: 0px;

  position: absolute;
  inset: 0;
  pointer-events: none;
  font-family: var(--font-retro);
  /* A double tap on the world must not select the hidden block name or the hotbar's text. */
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.hud.tools-hidden {
  --strip-offset: var(--top-strip-height);
}

.hud.side.tools-hidden {
  --strip-offset: var(--side-strip-width);
}

.hud.strip-dragged {
  --strip-offset: var(--strip-drag);
}

.hud > * {
  pointer-events: auto;
}

.corner {
  position: absolute;
  top: calc(14px + var(--safe-top));
  right: calc(14px + var(--safe-right));
  display: flex;
  gap: 8px;
}

/*
 * On a phone, a strip along the top edge, a twin of the hotbar drawer: it slides up out of view
 * but for its ear. The buttons share the width; they only narrow on the narrowest screens, so
 * the strip keeps its height. It reaches under the notch and the status bar, its buttons clear
 * of them.
 */
.corner.strip {
  top: 0;
  right: 0;
  left: 0;
  justify-content: space-between;
  gap: 4px;
  padding: calc(8px + var(--safe-top)) calc(8px + var(--safe-right)) 8px
    calc(8px + var(--safe-left));
  border-bottom: 3px solid #000;
  background: rgba(20, 20, 24, 0.85);
  box-shadow: inset 0 -2px 0 #555;
  touch-action: none;
  translate: 0 calc(-1 * var(--strip-offset));
  transition: translate var(--strip-motion);
}

.corner.strip > * {
  flex: 0 1 46px;
  min-width: 0;
}

/* On its side, the strip stands along the right edge and slides out to the right. */
.side .corner.strip {
  top: 0;
  bottom: 0;
  left: auto;
  flex-direction: column;
  padding: calc(8px + var(--safe-top)) calc(8px + var(--safe-right)) calc(8px + var(--safe-bottom))
    8px;
  border-bottom: none;
  border-left: 3px solid #000;
  box-shadow: inset 2px 0 0 #555;
  translate: var(--strip-offset) 0;
}

.side .corner.strip > * {
  min-height: 0;
}

.strip .history-end {
  margin: 0;
}

/*
 * Hangs from the middle of the strip, as the hotbar's ear does, and moves with the strip. As the
 * strip slides past the notch, the ear grows on the screen's side, so that folded it fills the
 * notch's band and its arrow is clear below it.
 */
.top-ear {
  /* How far the strip has slid past the notch. */
  --ear-growth: max(0px, var(--strip-offset) - var(--strip-depth) + 3px);

  position: absolute;
  top: calc(var(--top-strip-height) - 3px);
  left: 50%;
  display: grid;
  place-items: center;
  width: 64px;
  padding: calc(11px + var(--ear-growth)) 0 8px;
  border-top: none;
  border-radius: 0;
  /* Folded, it lies on the screen's edge, where the panel's inner line would end it. */
  box-shadow:
    inset 2px 0 #555,
    inset -2px 0 #555,
    inset 0 -2px #555;
  color: #ddd;
  font-size: 22px;
  touch-action: none;
  translate: -50% calc(-1 * var(--strip-offset));
  cursor: pointer;
  transition:
    translate var(--strip-motion),
    padding var(--strip-motion);
}

.side .top-ear {
  top: 50%;
  right: calc(var(--side-strip-width) - 3px);
  left: auto;
  width: auto;
  height: 64px;
  padding: 0 calc(11px + var(--ear-growth)) 0 8px;
  border-top: 3px solid #000;
  border-right: none;
  box-shadow:
    inset 2px 0 #555,
    inset 0 2px #555,
    inset 0 -2px #555;
  translate: var(--strip-offset) -50%;
}

/* Under a finger they follow the finger, with no delay. */
.strip-dragged .corner.strip,
.strip-dragged .top-ear {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .corner.strip,
  .top-ear {
    transition: none;
  }
}

/* The ear's arrow points the way the strip comes out, and back once it is out. */
.toggle-icon {
  transition: rotate 0.2s;
}

.top-ear:not(.closed) .toggle-icon {
  rotate: 180deg;
}

.side .top-ear.closed .toggle-icon {
  rotate: 90deg;
}

.side .top-ear:not(.closed) .toggle-icon {
  rotate: -90deg;
}

/* A tool that is on: pressed in and lit, as debug mode's chosen speed. */
.blocky-button.pressed {
  background: #7b85c6;
  box-shadow:
    inset 3px 3px 0 #4a528a,
    inset -3px -3px 0 #a9b1ee;
}

/* Undo and redo stand a little apart from the buttons that open things. */
.history-end {
  margin-right: 8px;
}

.dock {
  /* More than the hotbar's height and its distance from the screen's edge. */
  --strip-shift: calc(88px + var(--safe-bottom));

  position: absolute;
  bottom: calc(14px + var(--safe-bottom));
  left: 50%;
  transform: translateX(-50%);
}

/*
 * The two bars ride one strip, the action bar stacked a little above the hotbar, and the strip
 * slides: down to bring the action bar in (the hotbar leaves below the screen), up to bring
 * the hotbar back. Both move the same distance at the same pace, so they never cross or cover
 * each other. Above its place the action bar would hang over the world, so it fades there.
 */
.docked {
  transition: transform var(--strip-motion);
}

.docked.away {
  transform: translateY(var(--strip-shift));
}

.action-bar {
  position: absolute;
  bottom: 0;
  left: 50%;
  translate: -50% 0;
  /* It fades in and out gradually over the whole slide. */
  transition:
    transform var(--strip-motion),
    opacity 0.38s ease-in-out;
}

.action-bar.away {
  opacity: 0;
  transform: translateY(calc(-1 * var(--strip-shift)));
}

@media (prefers-reduced-motion: reduce) {
  .docked,
  .docked.away {
    transition: none;
  }
}

/*
 * On a phone the strip lies on the bottom edge, as a drawer: a finger slides it down and up
 * (or its ear is tapped), and down it is hidden but for the ear, which shows the block in hand.
 * The bars reach down past the home indicator, their slots clear of it.
 */
.dock.drawer {
  --strip-shift: calc(2 * min(56px, calc((100vw - 40px) / 6)) + 40px + var(--safe-bottom));

  bottom: 0;
  touch-action: none;
  transform: translate(-50%, var(--drawer-offset));
  transition: transform var(--strip-motion);
}

/*
 * The bars lie on the screen's edge with no border there, so their dark background seems to go
 * on past it, under the home indicator.
 */
.drawer .docked {
  padding-bottom: calc(4px + var(--safe-bottom));
  border-bottom: none;
  box-shadow:
    inset 2px 0 #555,
    inset -2px 0 #555,
    inset 0 2px #555;
}

/* On its side, the drawer lies on the left edge, and the bars swap sideways. */
.side .dock.drawer {
  --strip-shift: calc(100% + 40px + var(--safe-left));

  top: 50%;
  bottom: auto;
  left: 0;
  transform: translate(calc(-1 * var(--drawer-offset)), -50%);
}

.side .drawer .docked {
  padding-bottom: 4px;
  padding-left: calc(4px + var(--safe-left));
  border-bottom: 3px solid #000;
  border-left: none;
  box-shadow:
    inset -2px 0 #555,
    inset 0 2px #555,
    inset 0 -2px #555;
}

.side .docked.away {
  transform: translateX(calc(-1 * var(--strip-shift)));
}

.side .action-bar {
  top: 50%;
  bottom: auto;
  left: 0;
  translate: 0 -50%;
}

.side .action-bar.away {
  transform: translateX(var(--strip-shift));
}

/* The arrowheads on the held block's frame poke out of the bar; folded, they would show. */
.dock.closed :deep(.turn-head) {
  visibility: hidden;
}

/* Under a finger it follows the finger, with no delay. */
.dock.drawer.dragged,
.dock.drawer.dragged .ear {
  transition: none;
}

/*
 * It rides on whichever bar is in view, which may be smaller than the hotbar. As the top strip's
 * ear, it grows on the screen's side as the drawer slides past the home indicator, so that
 * folded it fills the indicator's band and its grip is clear above it.
 */
.ear {
  --ear-growth: max(0px, var(--drawer-offset) - var(--bar-size) + 3px + var(--safe-bottom));

  position: absolute;
  bottom: calc(var(--bar-size) - 3px);
  left: 50%;
  display: grid;
  justify-items: center;
  min-width: 64px;
  padding: 5px 10px calc(6px + var(--ear-growth));
  border-bottom: none;
  border-radius: 0;
  box-shadow:
    inset 2px 0 #555,
    inset -2px 0 #555,
    inset 0 2px #555;
  translate: -50% 0;
  cursor: pointer;
  transition:
    bottom var(--strip-motion),
    padding var(--strip-motion),
    opacity var(--strip-motion);
}

/* Nothing to grab while the drawer cannot be put away. */
.dock.locked .ear {
  opacity: 0;
}

.side .ear {
  top: 50%;
  bottom: auto;
  --ear-growth: max(0px, var(--drawer-offset) - var(--bar-size) + 3px + var(--safe-left));

  left: calc(var(--bar-size) - 3px);
  grid-auto-flow: column;
  align-items: center;
  /* Its own width: the drawer it hangs on leaves it no room. */
  width: max-content;
  min-width: 0;
  min-height: 64px;
  padding: 10px 6px 10px calc(5px + var(--ear-growth));
  border-bottom: 3px solid #000;
  border-left: none;
  box-shadow:
    inset -2px 0 #555,
    inset 0 2px #555,
    inset 0 -2px #555;
  translate: 0 -50%;
  transition:
    left var(--strip-motion),
    padding var(--strip-motion),
    opacity var(--strip-motion);
}

/* Lines across the way it slides, as on a handle to be grabbed. */
.grip {
  width: 28px;
  height: 4px;
  background: #8a8b92;
  box-shadow: 0 2px 0 #000;
}

.side .grip {
  width: 4px;
  height: 28px;
  box-shadow: 2px 0 0 #000;
}

.held {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows var(--strip-motion),
    grid-template-columns var(--strip-motion),
    opacity var(--strip-motion);
}

.closed .held {
  grid-template-rows: 1fr;
  opacity: 1;
}

.side .held {
  grid-template-rows: none;
  grid-template-columns: 0fr;
}

.side .closed .held {
  grid-template-columns: 1fr;
}

.held-inner {
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* A margin, not the container's padding, so the folded ear keeps no gap beside its grip. */
.held-inner > * {
  margin-top: 4px;
}

.side .held-inner > * {
  margin-top: 0;
  margin-left: 6px;
}

.ear-icon {
  color: #9fc4ff;
  font-size: 26px;
}

@media (prefers-reduced-motion: reduce) {
  .held,
  .dock.drawer,
  .side .ear {
    transition: none;
  }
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

.block-name {
  bottom: calc(86px + var(--safe-bottom));
  white-space: nowrap;
  color: #fff;
  font: 30px var(--font-pixel);
  text-shadow: 3px 3px #000;
}

.block-name.phone {
  bottom: calc(2 * min(56px, calc((100vw - 40px) / 6)) + 56px + var(--safe-bottom));
}

.block-name.low {
  bottom: calc(84px + var(--safe-bottom));
}

.side .block-name {
  bottom: calc(20px + var(--safe-bottom));
}

/* On a dark plate, so it reads over any part of the world, light or dark. Above the menu too. */
.toast {
  z-index: 1;
  top: calc(70px + var(--safe-top));
  padding: 2px 14px;
  border: 3px solid #000;
  background: rgba(20, 20, 24, 0.88);
  box-shadow: inset 0 0 0 2px #555;
  color: #8f8;
  font-size: 30px;
  text-shadow: 2px 2px #000;
  /* One line where it fits; a long message on a narrow screen wraps instead of running off. */
  width: max-content;
  max-width: calc(100% - 48px);
  text-align: center;
}

/* Below the open top strip and its ear. */
.toast.low {
  top: calc(var(--top-strip-height) + 56px);
}

/* Between the drawer on the left and the strip on the right. */
.side .toast {
  max-width: calc(100% - 2 * 190px);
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

/* On a low screen the menu scrolls; it keeps clear of the notch and the home indicator. */
.shade {
  position: absolute;
  inset: 0;
  display: grid;
  box-sizing: border-box;
  padding: var(--safe-padding);
  overflow-y: auto;
  background: rgba(0, 0, 0, 0.6);
}

.menu {
  /* On a narrow phone its buttons stand one under another, and the title shrinks to fit. */
  container-type: inline-size;

  display: grid;
  gap: 10px;
  width: min(480px, calc(100% - 32px));
  margin: auto;
  padding: 16px 0;
  text-align: center;
}

/*
 * On its side the margin above and below is small: with the home indicator's band, the usual one
 * would leave a phone as low as an iPhone mini scrolling a few pixels with every button in view.
 */
.side .menu {
  gap: 8px;
  padding: 8px 0;
}

.side .menu h1 {
  margin: 0;
  font-size: 28px;
}

.menu h1 {
  margin: 0 0 12px;
  color: #fff;
  font: min(40px, 11cqi) var(--font-pixel);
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

/* Too narrow for two labels side by side. */
@container (max-width: 419px) {
  .row {
    grid-template-columns: 1fr;
  }
}

.row.single {
  grid-template-columns: 1fr;
}
</style>
