<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { HOTBAR_SLOTS, hotbarIcon, type HotbarState } from '../game/hotbar';
import { workshopSkin } from '../renderer/skins/workshop';
import BlockIcon from './BlockIcon.vue';

defineProps<{ state: HotbarState }>();
const emit = defineEmits<{ select: [index: number] }>();
const { t } = useI18n();
</script>

<template>
  <nav class="slots blocky-panel" :aria-label="t('hotbar.label')">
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
</template>

<style scoped>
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
  cursor: pointer;
}

.slot:not(.selected):hover {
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
</style>
