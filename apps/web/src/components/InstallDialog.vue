<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useKeyHelpBlocker } from '../input/keyHelp';
import { vScrollCue } from '../scrollCue';
import PixelIcon, { type IconName } from './PixelIcon.vue';

const emit = defineEmits<{ done: [] }>();
const { t } = useI18n();
useKeyHelpBlocker();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const body = useTemplateRef<HTMLDivElement>('body');

/** The steps on an iPhone or iPad, each with the picture of what to tap where it has one. */
const STEPS: readonly { readonly key: string; readonly icon?: IconName }[] = [
  { key: 'install.share', icon: 'share' },
  { key: 'install.add', icon: 'addToHome' },
  { key: 'install.launch' },
];

onMounted(() => {
  dialog.value?.showModal();
  // On a low screen the text scrolls; it starts at the title, not at the focused Done button.
  body.value?.scrollTo(0, 0);
});

function onCancel(event: Event): void {
  event.preventDefault();
  emit('done');
}
</script>

<template>
  <dialog
    ref="dialog"
    class="install"
    :aria-label="t('install.title')"
    @cancel="onCancel"
    @keydown.stop
  >
    <div ref="body" v-scroll-cue class="body blocky-scroll">
      <h1>{{ t('install.title') }}</h1>
      <ol>
        <li v-for="(step, index) in STEPS" :key="step.key">
          <span class="number">{{ index + 1 }}</span>
          <span>
            {{ t(step.key) }}
            <PixelIcon v-if="step.icon" class="icon" :name="step.icon" />
          </span>
        </li>
      </ol>
      <p class="why">{{ t('install.why') }}</p>
      <button type="button" class="blocky-button" autofocus @click="emit('done')">
        {{ t('install.done') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.install {
  box-sizing: border-box;
  width: min(560px, calc(var(--safe-width) - 32px));
  max-height: calc(var(--safe-height) - 32px);
  padding: 0;
  overflow: hidden;
  border: 3px solid #000;
  border-radius: 0;
  background: rgba(20, 20, 24, 0.96);
  box-shadow: inset 0 0 0 2px #555;
  color: #fff;
  font: 26px var(--font-retro);
  text-align: left;
}

/* The steps scroll inside the frame, so the frame can hold the scroll cue beside it. */
.install[open] {
  display: flex;
  flex-direction: column;
}

.body {
  min-height: 0;
  padding: 20px 24px;
}

.install::backdrop {
  background: rgba(0, 0, 0, 0.6);
}

h1 {
  margin: 0 0 14px;
  color: #ffe14d;
  font: inherit;
  font-size: 30px;
}

ol {
  display: grid;
  gap: 10px;
  margin: 0 0 14px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 12px;
}

.number {
  flex: none;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 3px solid #000;
  background: #6f6f6f;
  box-shadow:
    inset -2px -2px 0 #444,
    inset 2px 2px 0 #a0a0a0;
  font-size: 22px;
}

/* In the line of text, as the button looks on the screen. */
.icon {
  display: inline-block;
  margin-left: 4px;
  font-size: 26px;
  vertical-align: -4px;
  color: #7b85c6;
}

.why {
  margin: 0 0 16px;
  color: #a8a8a8;
  font-size: 22px;
}

button {
  display: block;
  margin-left: auto;
  padding: 4px 28px;
}
</style>
