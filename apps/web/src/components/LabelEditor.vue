<script setup lang="ts">
import { MAX_LABEL_LENGTH } from '@ruda/core';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LabelPlacement } from '../game/game';
import { useKeyHelpBlocker } from '../input/keyHelp';
import { LABEL_FONT_FAMILY, LABEL_PADDING } from '../renderer/labels';

const props = defineProps<{ text: string; placement: LabelPlacement }>();
/** `done` carries the new text (empty removes the label), or undefined when cancelled. */
const emit = defineEmits<{ done: [text: string | undefined] }>();
const { t } = useI18n();

/** Room for a short label (and the placeholder) before the field starts to grow. */
const MIN_WIDTH_CHARS = 10;
/** Room kept between the field and the screen's right edge. */
const EDGE_ROOM_PX = 8;

const draft = ref(props.text);
const input = useTemplateRef<HTMLInputElement>('input');
let finished = false;

useKeyHelpBlocker();

const style = computed(() => {
  const { left, top, height, fontPx, coveredRight } = props.placement;
  const padding = fontPx * LABEL_PADDING;
  return {
    left: `${left}px`,
    top: `${top}px`,
    height: `${height}px`,
    font: `${fontPx}px ${LABEL_FONT_FAMILY}`,
    padding: `0 ${padding}px`,
    // As wide as the label it becomes, and growing with the text: the font is monospaced.
    // The extra pixels keep the caret after the last letter in view.
    width: `calc(${Math.max([...draft.value].length, MIN_WIDTH_CHARS)}ch + 2px)`,
    // It never runs past the screen's right edge (the page would jump to follow the caret),
    // nor under the interface there; a longer text scrolls inside it.
    maxWidth: `calc(100% - ${left + 2 * padding + EDGE_ROOM_PX}px - max(var(--safe-right), ${coveredRight}px))`,
  };
});

/** Pasted tabs or line breaks become spaces; a label is a single line. */
function cleaned(text: string): string {
  return text.replace(/\p{Cc}+/gu, ' ').trim();
}

function finish(text: string | undefined): void {
  if (finished) return;
  finished = true;
  emit('done', text === undefined ? undefined : cleaned(text));
}

function onKeyDown(event: KeyboardEvent): void {
  // The world screen behind must not see these keys (Escape would open the menu).
  event.stopPropagation();
  if (event.key === 'Enter') {
    event.preventDefault();
    finish(draft.value);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    finish(undefined);
  }
}

onMounted(() => {
  input.value?.focus();
  input.value?.select();
});
</script>

<template>
  <input
    ref="input"
    v-model="draft"
    class="label-editor blocky-field"
    :style="style"
    :maxlength="MAX_LABEL_LENGTH"
    :aria-label="t('game.label.field')"
    :placeholder="t('game.label.placeholder')"
    spellcheck="false"
    enterkeyhint="done"
    autocomplete="off"
    @keydown="onKeyDown"
    @blur="finish(draft)"
  />
</template>

<style scoped>
.label-editor {
  position: absolute;
  box-sizing: content-box;
  margin: 0;
  border: none;
  background: rgba(0, 0, 0, 0.75);
}

.label-editor::placeholder {
  color: #aaa;
}
</style>
