<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AreaCommandName, HotbarState } from '../game/hotbar';
import { keyLabel } from '../input/keyHelp';
import { phoneUi, sideUi, touchUi } from '../input/touchUi';
import PixelIcon, { type IconName } from './PixelIcon.vue';

const props = defineProps<{ state: HotbarState }>();
const emit = defineEmits<{
  command: [command: AreaCommandName];
  /** Lets go of what is in hand, or else of the selection. */
  cancel: [];
}>();
const { t } = useI18n();

/** One thing that can be done now: a command, letting go, or the click that places. */
interface Action {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly keys: string;
  /** A hint for the mouse with no button of its own, like the click that places. */
  readonly hintOnly?: boolean;
  readonly command?: AreaCommandName;
  readonly tip?: string;
  /** Set a little apart from the commands before it. */
  readonly apart?: boolean;
}

/** How many actions fit side by side on a phone; more wrap into a second row. */
const PHONE_COLUMNS = 4;
/** How many actions fit one above another on a phone on its side; more take a second column. */
const SIDE_ROWS = 4;

/** Keys are written short (^C for Ctrl+C, as terminals do), so the slots stay narrow. */
const SELECTION_COMMANDS: readonly [AreaCommandName, IconName, string][] = [
  ['copy', 'copy', '^C'],
  ['cut', 'cut', '^X'],
  ['paste', 'paste', '^V'],
  ['rotate', 'rotate', 'R'],
  ['module', 'module', 'M'],
  ['delete', 'delete', 'deleteShort'],
];

/**
 * With something in hand, only what can be done with it; otherwise the commands on the
 * selection. The mouse places with a click, so Place is only a hint there; on a touch screen
 * the world moves under what is in hand, and Place is a button.
 */
const actions = computed<readonly Action[]>(() => {
  const holding = props.state.holding;
  if (holding) {
    // By touch a module is placed once, as a paste is; with the mouse it stays in hand.
    const copies = holding === 'module' && !touchUi.value;
    const label = t(copies ? 'actionBar.placeCopies' : 'actionBar.place');
    return [
      touchUi.value
        ? { id: 'place', icon: 'place', label, keys: '', command: 'place' }
        : { id: 'place', icon: 'place', label, keys: keyLabel(t, 'leftClick'), hintOnly: true },
      { id: 'rotate', icon: 'rotate', label: t('actionBar.rotate'), keys: 'R', command: 'rotate' },
      { id: 'cancel', icon: 'deselect', label: t('actionBar.letGo'), keys: 'Esc', apart: true },
    ];
  }
  return [
    ...SELECTION_COMMANDS.map(([command, icon, keys]) => ({
      id: command,
      icon,
      label: t(`actionBar.${command}`),
      keys: keyLabel(t, keys),
      command,
      apart: command === 'delete',
    })),
    {
      id: 'cancel',
      icon: 'deselect',
      label: t('actionBar.deselect'),
      keys: 'Esc',
      tip: t('actionBar.deselectTip'),
      apart: true,
    },
  ];
});

function unavailable(action: Action): boolean {
  return action.command !== undefined && !props.state.available[action.command];
}

function run(action: Action): void {
  if (action.command) emit('command', action.command);
  else emit('cancel');
}
</script>

<template>
  <nav
    class="bar blocky-panel"
    :class="{ phone: phoneUi, side: sideUi }"
    :style="{
      '--columns': Math.min(actions.length, PHONE_COLUMNS),
      '--side-columns': Math.ceil(actions.length / SIDE_ROWS),
    }"
    :aria-label="t('actionBar.label')"
  >
    <template v-for="action in actions" :key="action.id">
      <div v-if="action.hintOnly" class="action hint" :class="{ apart: action.apart }">
        <PixelIcon class="icon" :name="action.icon" />
        <span class="name">{{ action.label }}</span>
        <kbd v-if="!touchUi" class="key">{{ action.keys }}</kbd>
      </div>
      <button
        v-else
        type="button"
        class="action"
        :class="{ apart: action.apart, unavailable: unavailable(action) }"
        :aria-disabled="unavailable(action)"
        :title="action.tip"
        @click="run(action)"
      >
        <PixelIcon class="icon" :name="action.icon" />
        <span class="name">{{ action.label }}</span>
        <kbd v-if="!touchUi" class="key">{{ action.keys }}</kbd>
      </button>
    </template>
  </nav>
</template>

<style scoped>
.bar {
  display: flex;
  gap: 3px;
  padding: 4px;
}

.action {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 3px;
  min-width: 64px;
  height: 64px;
  box-sizing: border-box;
  padding: 4px 8px;
  border: none;
  border-radius: 0;
  background: #26272c;
  color: #e8e8e8;
  cursor: pointer;
}

@media (hover: hover) {
  .action:hover {
    background: #3a3b42;
  }
}

.action:focus-visible,
.action:active {
  background: #3a3b42;
  outline: none;
}

/* On a phone the actions wrap into rows as tall as the hotbar's, filling the screen's width. */
.bar.phone {
  --slot: min(84px, calc((100vw - 40px) / 4));

  display: grid;
  grid-template-columns: repeat(var(--columns), var(--slot));
}

.phone .action {
  width: var(--slot);
  min-width: 0;
  height: min(56px, calc((100vw - 48px) / 6));
  padding: 2px;
}

.phone .apart {
  margin-left: 0;
}

/*
 * On a phone on its side, the actions stand in a column along the left edge, and in a second
 * one when there are more than fit (the selection's).
 */
.bar.side {
  --slot: 84px;

  grid-template-columns: repeat(var(--side-columns), var(--slot));
}

.side .action {
  height: min(56px, calc((100dvh - var(--safe-top) - var(--safe-bottom) - 48px) / 4));
}

.phone .name {
  font-size: 17px;
}

.apart {
  margin-left: 10px;
}

.icon {
  font-size: 22px;
}

.name {
  font: 18px var(--font-retro);
  line-height: 1;
  white-space: nowrap;
}

.key {
  color: #8a8b92;
  font: 13px var(--font-pixel);
  line-height: 1;
  white-space: nowrap;
}

/* The click that places is done on the world, so it reads as a hint, not a button. */
.hint {
  background: none;
  cursor: default;
}

@media (hover: hover) {
  .hint:hover {
    background: none;
  }
}

.hint:active {
  background: none;
}

.unavailable,
.unavailable .key {
  color: #5b5c63;
  cursor: default;
}

@media (hover: hover) {
  .unavailable:hover {
    background: #26272c;
  }
}

/* A tap on what cannot be done lights nothing up; the notice it brings says why. */
.unavailable:active {
  background: #26272c;
}
</style>
