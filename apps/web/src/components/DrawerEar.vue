<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { sideUi } from '../input/touchUi';

/**
 * The handle of the phone's drawer, hanging from the bar it rides on. The slot holds what is in
 * hand, which slides out of the ear as the drawer closes, and back in.
 */
defineProps<{ open: boolean; locked: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
const { t } = useI18n();
</script>

<template>
  <button
    type="button"
    class="ear blocky-panel"
    :class="{ side: sideUi, closed: !open, locked }"
    :aria-label="t(open ? 'hotbar.hide' : 'hotbar.show')"
    :aria-expanded="open"
    :disabled="locked"
    @click="emit('toggle')"
  >
    <span class="grip" />
    <span class="held">
      <span class="held-inner">
        <slot />
      </span>
    </span>
  </button>
</template>

<style scoped>
/*
 * As the top strip's ear, it grows on the screen's side as the drawer slides past the home
 * indicator, so that folded it fills the indicator's band and its grip is clear above it.
 */
.ear {
  --ear-growth: max(0px, var(--drawer-offset) - var(--bar-size) + 3px + var(--safe-bottom));

  position: absolute;
  bottom: calc(100% - 3px);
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
    padding var(--strip-motion),
    opacity var(--strip-motion);
}

/* Nothing to grab while the drawer cannot be put away. */
.ear.locked {
  opacity: 0;
}

.ear.side {
  --ear-growth: max(0px, var(--drawer-offset) - var(--bar-size) + 3px + var(--safe-left));

  top: 50%;
  bottom: auto;
  left: calc(100% - 3px);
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

.side.closed .held {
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
.held-inner > :slotted(*) {
  margin-top: 4px;
}

.side .held-inner > :slotted(*) {
  margin-top: 0;
  margin-left: 6px;
}

@media (prefers-reduced-motion: reduce) {
  .ear,
  .held {
    transition: none;
  }
}
</style>
