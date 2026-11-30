<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  AREA_COMMANDS,
  HOTBAR_SLOTS,
  hotbarIcon,
  slotKey,
  type AreaCommandName,
  type EditMode,
  type HotbarState,
} from '../game/hotbar';
import { workshopSkin } from '../renderer/skins/workshop';
import BlockIcon from './BlockIcon.vue';
import PixelIcon, { type IconName } from './PixelIcon.vue';

defineProps<{ state: HotbarState }>();
const emit = defineEmits<{
  select: [index: number];
  command: [command: AreaCommandName];
  mode: [mode: EditMode];
}>();
const { t } = useI18n();

const COMMAND_ICONS: Readonly<Record<AreaCommandName, IconName>> = {
  copy: 'copy',
  cut: 'cut',
  paste: 'paste',
  rotate: 'rotate',
  module: 'module',
  delete: 'delete',
};
</script>

<template>
  <div class="bar">
    <!-- The mode switch is the end of the prism: it rolls over with the hotbar, so its other
         face (where the switch leads back) comes up together with the other side. -->
    <button
      type="button"
      class="mode tip-above"
      :data-tip="`${t(state.mode === 'build' ? 'hotbar.toSelect' : 'hotbar.toBuild')} [V]`"
      :aria-label="t(state.mode === 'build' ? 'hotbar.toSelect' : 'hotbar.toBuild')"
      @click="emit('mode', state.mode === 'build' ? 'select' : 'build')"
    >
      <span class="prism" :class="{ turned: state.mode === 'select' }">
        <span class="face front mode-face"><PixelIcon name="select" /></span>
        <span class="face under mode-face"><PixelIcon name="build" /></span>
      </span>
    </button>
    <!-- A prism with the blocks on its front and the commands underneath; it rolls up to them. -->
    <div class="prism" :class="{ turned: state.mode === 'select' }">
      <nav
        class="face front slots blocky-panel"
        :aria-label="t('hotbar.label')"
        :aria-hidden="state.mode !== 'build'"
        :inert="state.mode !== 'build'"
      >
        <button
          v-for="(type, index) in HOTBAR_SLOTS"
          :key="type"
          type="button"
          class="slot"
          :class="{ selected: index === state.selected }"
          :title="t(`blocks.${type}`)"
          @click="emit('select', index)"
        >
          <BlockIcon
            class="icon"
            :block="hotbarIcon(type, state.facing)"
            :skin="workshopSkin"
            :size="34"
          />
          <!-- With a module in hand no block is held, so no slot is framed. -->
          <span v-if="index === state.selected && state.holding !== 'module'" class="frame" />
        </button>
      </nav>
      <nav
        class="face under slots blocky-panel"
        :aria-label="t('hotbar.commands')"
        :aria-hidden="state.mode !== 'select'"
        :inert="state.mode !== 'select'"
      >
        <button
          v-for="(command, index) in AREA_COMMANDS"
          :key="command"
          type="button"
          class="slot command"
          :class="{ unavailable: !state.available[command] }"
          :title="`${t(`hotbar.command.${command}`)} [${slotKey(index)}]`"
          @click="emit('command', command)"
        >
          <PixelIcon class="command-icon" :name="COMMAND_ICONS[command]" />
          <span class="key">{{ slotKey(index) }}</span>
        </button>
        <!-- The face is as long as the block hotbar; the slots without a command stay empty. -->
        <span v-for="n in HOTBAR_SLOTS.length - AREA_COMMANDS.length" :key="n" class="slot empty" />
      </nav>
    </div>
  </div>
</template>

<style scoped>
/*
 * Both faces of the prism are as wide as the block hotbar, so the mode button stays in place.
 * The prism rolls without perspective, flat like the rest of the game, so the hotbar and the
 * switch beside it roll over alike and nothing needs a shared vanishing point.
 */
.bar {
  --face-height: calc(50px + 2 * 4px + 2 * 3px);
  --bar-width: calc(10 * 50px + 9 * 3px + 2 * 4px + 2 * 3px);
  --mode-gap: 12px;

  position: relative;
  width: var(--bar-width);
  height: var(--face-height);
}

/* The prism turns about its middle, half its depth behind the front face. */
.prism {
  position: relative;
  width: 100%;
  height: 100%;
  transform: translateZ(calc(var(--face-height) / -2));
  transform-style: preserve-3d;
  transition: transform 0.4s ease-in-out;
}

.prism.turned {
  transform: translateZ(calc(var(--face-height) / -2)) rotateX(90deg);
}

.face {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  backface-visibility: hidden;
}

.front {
  transform: translateZ(calc(var(--face-height) / 2));
}

.under {
  transform: rotateX(-90deg) translateZ(calc(var(--face-height) / 2));
}

.slot.empty {
  cursor: default;
}

.slot.empty:hover {
  background: #26272c;
}

/* The switch is the end of the prism, set apart: it rolls over together with the hotbar. */
.mode {
  position: absolute;
  top: 0;
  left: calc(100% + var(--mode-gap));
  width: var(--face-height);
  height: var(--face-height);
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
}

.mode .prism {
  display: block;
}

.mode-face {
  display: grid;
  place-items: center;
  border: 3px solid #000;
  background: #6f6f6f;
  box-shadow:
    inset -3px -3px 0 #444,
    inset 3px 3px 0 #a0a0a0;
  color: #eee;
  font-size: 30px;
}

.mode:hover .mode-face,
.mode:focus-visible .mode-face {
  background: #7b85c6;
  box-shadow:
    inset -3px -3px 0 #4a528a,
    inset 3px 3px 0 #a9b1ee;
}

.mode:focus-visible {
  outline: none;
}

.slots {
  display: flex;
  gap: 3px;
  padding: 4px;
}

.slot {
  position: relative;
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  padding: 0;
  border: none;
  border-radius: 0;
  background: #26272c;
  color: #e8e8e8;
  cursor: pointer;
}

.slot:not(.selected):hover {
  background: #3a3b42;
}

.slot.selected {
  z-index: 1;
}

.command-icon {
  font-size: 30px;
}

.command.unavailable {
  color: #5b5c63;
  cursor: default;
}

.command.unavailable:hover {
  background: #26272c;
}

.key {
  position: absolute;
  right: 3px;
  bottom: 1px;
  color: #8a8b92;
  font: 14px var(--font-pixel);
}

/* The blocks are mid-toned, so on the dark slots they get a little brighter. */
.icon {
  filter: brightness(1.2) contrast(1.1);
}

/*
 * The selection frame reaches past the slot and the panel on every side. It is an element, not
 * a pseudo-element: inside the turned prism, Chromium can miss repainting a pseudo-element.
 */
.frame {
  position: absolute;
  inset: -9px;
  border: 4px solid #fff;
  box-shadow:
    0 0 0 2px #000,
    inset 0 0 0 2px #000;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .prism {
    transition: none;
  }
}
</style>
