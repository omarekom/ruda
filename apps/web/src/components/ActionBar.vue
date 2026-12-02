<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AreaCommandName, HotbarState } from '../game/hotbar';
import { keyLabel } from '../input/keyHelp';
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

const SELECTION_COMMANDS: readonly [AreaCommandName, IconName, string][] = [
  ['copy', 'copy', 'Ctrl+C'],
  ['cut', 'cut', 'Ctrl+X'],
  ['paste', 'paste', 'Ctrl+V'],
  ['rotate', 'rotate', 'R'],
  ['module', 'module', 'M'],
  ['delete', 'delete', 'delete'],
];

/** With something in hand, only what can be done with it; otherwise the commands on the selection. */
const actions = computed<readonly Action[]>(() => {
  const holding = props.state.holding;
  if (holding) {
    return [
      {
        id: 'place',
        icon: 'place',
        label: t(holding === 'module' ? 'actionBar.placeCopies' : 'actionBar.place'),
        keys: keyLabel(t, 'leftClick'),
        hintOnly: true,
      },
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
  <nav class="bar blocky-panel" :aria-label="t('actionBar.label')">
    <template v-for="action in actions" :key="action.id">
      <div v-if="action.hintOnly" class="action hint" :class="{ apart: action.apart }">
        <PixelIcon class="icon" :name="action.icon" />
        <span class="name">{{ action.label }}</span>
        <kbd class="key">{{ action.keys }}</kbd>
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
        <kbd class="key">{{ action.keys }}</kbd>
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

.action:hover,
.action:focus-visible {
  background: #3a3b42;
  outline: none;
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

.hint:hover {
  background: none;
}

.unavailable,
.unavailable .key {
  color: #5b5c63;
  cursor: default;
}

.unavailable:hover {
  background: #26272c;
}
</style>
