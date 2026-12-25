<script setup lang="ts">
import { isRotatable } from '@ruda/core';
import { useI18n } from 'vue-i18n';
import { HOTBAR_SLOTS, hotbarIcon, type HotbarState } from '../game/hotbar';
import { phoneUi, sideUi, touchUi } from '../input/touchUi';
import { workshopSkin } from '../renderer/skins/workshop';
import BlockIcon from './BlockIcon.vue';
import PixelIcon from './PixelIcon.vue';

defineProps<{ state: HotbarState }>();
const emit = defineEmits<{
  select: [index: number];
  /** The Select slot (touch only): the next press on the world selects. */
  selectArea: [];
}>();
const { t } = useI18n();
</script>

<template>
  <nav
    class="slots blocky-panel"
    :class="{ phone: phoneUi, side: sideUi }"
    :aria-label="t('hotbar.label')"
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
      <!-- With a module in hand no block is held, so no slot is framed; nor while the next press selects. -->
      <template v-if="index === state.selected && state.holding !== 'module' && !state.selectArmed">
        <!-- Clicking or tapping the held block again turns it: the frame shows it can turn. -->
        <span class="frame">
          <template v-if="isRotatable(type)">
            <PixelIcon class="turn-head right" name="turnHead" />
            <PixelIcon class="turn-head left" name="turnHead" />
          </template>
        </span>
      </template>
    </button>
    <button
      v-if="touchUi"
      type="button"
      class="slot select-slot"
      :class="{ selected: state.selectArmed }"
      :aria-pressed="state.selectArmed"
      :aria-label="t('hotbar.select')"
      @click="emit('selectArea')"
    >
      <PixelIcon class="select-icon" name="select" />
      <span v-if="state.selectArmed" class="frame armed" />
    </button>
  </nav>
</template>

<style scoped>
.slots {
  display: flex;
  gap: 3px;
  padding: 4px;
}

/*
 * On a phone the blocks wrap into two rows of large slots, easy to hit with a finger, with the
 * Select slot standing apart beside them, as tall as both rows.
 */
.slots.phone {
  --slot: min(56px, calc((100vw - 48px) / 6));

  display: grid;
  /* The Select slot's column holds its gap from the blocks too, so it stays inside the panel. */
  grid-template-columns: repeat(5, var(--slot)) calc(var(--slot) + 6px);
}

/*
 * On a phone on its side the two rows stand as two columns along the left edge, the Select slot
 * below them, as wide as both.
 */
.slots.side {
  --slot: min(56px, calc((100dvh - var(--safe-top) - var(--safe-bottom) - 56px) / 6));

  grid-template-rows: repeat(5, var(--slot)) calc(var(--slot) + 6px);
  grid-template-columns: repeat(2, var(--slot));
  grid-auto-flow: column;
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
  cursor: pointer;
}

.phone .slot {
  width: var(--slot);
  height: var(--slot);
}

@media (hover: hover) {
  .slot:not(.selected):hover {
    background: #3a3b42;
  }
}

.slot:active {
  background: #3a3b42;
}

.slot.selected {
  z-index: 1;
}

/* The blocks are mid-toned, so on the dark slots they get a little brighter. */
.icon {
  filter: brightness(1.2) contrast(1.1);
}

/* The selection frame reaches past the slot and the panel on every side. */
.frame {
  position: absolute;
  inset: -9px;
  border: 4px solid #fff;
  box-shadow:
    0 0 0 2px #000,
    inset 0 0 0 2px #000;
  pointer-events: none;
}

.phone .frame {
  inset: -5px;
}

/*
 * Arrowheads on two corners of the frame, as if it spun: clicking again turns the block. Each is
 * outlined in black one pixel wide, as the frame is.
 */
.turn-head {
  position: absolute;
  color: #fff;
  font-size: 18px;
  filter: drop-shadow(2px 0 #000) drop-shadow(-2px 0 #000) drop-shadow(0 2px #000)
    drop-shadow(0 -2px #000);
}

.turn-head.right {
  top: 4px;
  right: -13px;
}

.turn-head.left {
  bottom: 4px;
  left: -13px;
  rotate: 180deg;
}

/* Set a little apart from the blocks, as it is a tool, not a block. */
.select-slot {
  margin-left: 10px;
  color: #9fc4ff;
}

.phone .select-slot {
  grid-row: 1 / span 2;
  grid-column: 6;
  width: auto;
  height: auto;
  margin-left: 6px;
}

.side .select-slot {
  grid-row: 6;
  grid-column: 1 / span 2;
  width: auto;
  height: auto;
  margin: 6px 0 0;
}

.select-icon {
  font-size: 28px;
}

/* Armed, it is framed in the selection's blue: the next press selects. */
.frame.armed {
  border-color: #5aa0ff;
}
</style>
