<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useKeyHelpBlocker } from '../input/keyHelp';
import { vScrollCue } from '../scrollCue';
import { APP_VERSION } from '../version';

const emit = defineEmits<{ done: [] }>();
const { t } = useI18n();
useKeyHelpBlocker();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const body = useTemplateRef<HTMLDivElement>('body');

/** Public contact details and where the source of this version can be found. */
const CONTACT_EMAIL = 'om@omarek.cz';
const REPOSITORY_URL = 'https://github.com/omarekom/ruda';
/** Made from the last commit by `pnpm build` (scripts/sourceZip.ts); the dev server makes it on demand. */
const SOURCE_ARCHIVE = `ruda_v${APP_VERSION}.zip`;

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
    class="about"
    :aria-label="t('about.title')"
    @cancel="onCancel"
    @keydown.stop
  >
    <div ref="body" v-scroll-cue class="body blocky-scroll">
      <h1>{{ t('app.title') }}</h1>
      <p>{{ t('about.description') }}</p>
      <p class="disclaimer">{{ t('about.disclaimer') }}</p>
      <p class="disclaimer">{{ t('about.madeWithClaude') }}</p>
      <!-- Side by side, or one above the other where they do not fit. -->
      <div class="links">
        <section class="contact">
          <h2>{{ t('about.contact') }}</h2>
          <a :href="`mailto:${CONTACT_EMAIL}`">{{ CONTACT_EMAIL }}</a>
        </section>
        <section class="source">
          <h2>{{ t('about.source') }}</h2>
          <a :href="REPOSITORY_URL" target="_blank" rel="noopener">{{ t('about.repository') }}</a>
          <a :href="SOURCE_ARCHIVE" download>{{ t('about.download') }}</a>
        </section>
      </div>
      <button type="button" class="blocky-button" autofocus @click="emit('done')">
        {{ t('about.done') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.about {
  box-sizing: border-box;
  width: min(640px, calc(var(--safe-width) - 32px));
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

/* The text scrolls inside the frame, so the frame can hold the scroll cue beside it. */
.about[open] {
  display: flex;
  flex-direction: column;
}

.body {
  min-height: 0;
  padding: 22px 26px;
}

.about::backdrop {
  background: rgba(0, 0, 0, 0.6);
}

h1 {
  margin: 0 0 12px;
  color: #ff3b2f;
  font: 48px var(--font-pixel);
  text-shadow: 4px 4px #5c1410;
}

p {
  margin: 0 0 10px;
}

.disclaimer {
  color: #a8a8a8;
  font-size: 22px;
}

.links {
  display: flex;
  flex-wrap: wrap;
  margin: 18px 0;
}

/* The contact takes what the source leaves, so the line under the headings runs unbroken. */
.contact {
  flex: 1 0 auto;
}

/* The source hugs the right edge. */
.source {
  flex: 1 0 auto;
  text-align: right;
}

.contact + .source h2 {
  padding-left: 16px;
}

h2 {
  margin: 0 0 4px;
  padding: 4px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.15);
  color: #ffe14d;
  font: inherit;
}

.links a {
  white-space: nowrap;
}

/* On a phone they stand one above the other. */
@media (max-width: 479px) {
  .links {
    flex-direction: column;
    gap: 14px;
  }

  .source {
    text-align: left;
  }

  .contact + .source h2 {
    padding-left: 0;
  }
}

.source a + a {
  margin-left: 16px;
}

a {
  color: #fff;
}

button {
  display: block;
  margin-left: auto;
  padding: 4px 28px;
}
</style>
