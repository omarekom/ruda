<script setup lang="ts">
import { createBlock, type Block } from '@ruda/core';
import { onMounted, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useKeyHelpBlocker } from '../input/keyHelp';
import { workshopSkin } from '../renderer/skins/workshop';
import { vScrollCue } from '../scrollCue';
import BlockIcon from './BlockIcon.vue';
import PixelArt, { type PixelArtImage } from './PixelArt.vue';

/** What each version brought, as a picture: a block, or 16×16 pixel art in the blocks' style. */
type VersionIcon = { readonly block: Block } | { readonly art: PixelArtImage };

/** A speech bubble with writing in it, for the labels of 1.1. */
const SPEECH_BUBBLE: PixelArtImage = {
  palette: { '#': '#1a1a1a', w: '#f4f4f4', g: '#c8c8c8', k: '#3a3a3a' },
  rows: [
    '................',
    '..###########...',
    '.#wwwwwwwwwww#..',
    '#wwwwwwwwwwwww#.',
    '#wkkkkkkkkkkww#.',
    '#wwwwwwwwwwwww#.',
    '#wkkkkkkkwkkkw#.',
    '#wwwwwwwwwwwww#.',
    '#wkkkkkwwwwwwg#.',
    '#gwwwwwwwwwwgg#.',
    '.#gggwwwggggg#..',
    '..###ggg######..',
    '....#gg#........',
    '....#g#.........',
    '....##..........',
    '................',
  ],
};

/** A loudspeaker with sound waves, for the sounds of 1.2. */
const SPEAKER: PixelArtImage = {
  palette: { '#': '#1a1a1a', l: '#bcbcbc', m: '#8c8c8c', d: '#5c5c5c', w: '#f4f4f4' },
  rows: [
    '................',
    '........##......',
    '.......#l#...w..',
    '......#lm#....w.',
    '.....#lmm#.w...w',
    '######mmm#..w..w',
    '#lllllmmm#..w..w',
    '#lmmmmmmm#..w..w',
    '#mmmmmmmm#..w..w',
    '#dddddmmd#..w..w',
    '######mdd#..w..w',
    '.....#ddd#.w...w',
    '......#dd#....w.',
    '.......#d#...w..',
    '........##......',
    '................',
  ],
};

/** A chip with shaded pins and a glowing core inside a wire loop, for the modules of 1.3. */
const CHIP: PixelArtImage = {
  palette: {
    '#': '#1a1a1a',
    l: '#bcbcbc',
    p: '#8c8c8c',
    M: '#7a7a7a',
    n: '#3e3e3e',
    d: '#2e2e2e',
    r: '#c62828',
    R: '#ff5a4a',
  },
  rows: [
    '................',
    '.....l.ll.l.....',
    '.....l.ll.l.....',
    '...##########...',
    '...#MMMMMMMM#...',
    '.ll#Mrrrrrrn#lp.',
    '...#Mrddddrn#...',
    '.ll#MrdRRdrn#lp.',
    '.ll#MrdRRdrn#lp.',
    '...#Mrddddrn#...',
    '.ll#Mrrrrrrn#lp.',
    '...#Mnnnnnnn#...',
    '...##########...',
    '.....l.ll.l.....',
    '.....p.pp.p.....',
    '................',
  ],
};

/** A phone with a wire to a lit lamp on its screen, for the touch screens of 1.4. */
const PHONE: PixelArtImage = {
  palette: {
    '#': '#1a1a1a',
    R: '#ff5a4a',
    b: '#2a2c31',
    l: '#bcbcbc',
    m: '#8c8c8c',
    n: '#5c5c5c',
    y: '#ffd54a',
  },
  rows: [
    '...##########...',
    '...#llllllll#...',
    '...#lbbbbbbl#...',
    '...#lbbbbbbl#...',
    '...#lbbbyybl#...',
    '...#lbbbyybl#...',
    '...#lbbbbRbl#...',
    '...#lbbbbRbl#...',
    '...#lbRRRRbl#...',
    '...#lbRbbbbl#...',
    '...#lbRbbbbl#...',
    '...#lbbbbbbl#...',
    '...#lbbbbbbl#...',
    '...#llllllll#...',
    '...#mmmnnmmm#...',
    '...##########...',
  ],
};

const ICON_SIZE = 64;

/** Every minor version gets an icon for its main feature; 1.0 shows the power block. */
const VERSION_ICONS: Readonly<Record<string, VersionIcon>> = {
  v1_0: { block: createBlock('power_block') },
  v1_1: { art: SPEECH_BUBBLE },
  v1_2: { art: SPEAKER },
  v1_3: { art: CHIP },
  v1_4: { art: PHONE },
};

const emit = defineEmits<{ done: [] }>();
const { t, te, tm, rt } = useI18n();
useKeyHelpBlocker();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');

/** Newest first, as ordered in the locale file; the key "v1_0" stands for version 1.0. */
const versions = Object.keys(tm('changelog.versions') as Record<string, unknown>).map((key) => ({
  key,
  heading: heading(key),
  icon: VERSION_ICONS[key],
}));

/** The version number, followed by its informal name when it has one: "1.1 – Text update". */
function heading(key: string): string {
  const version = key.slice(1).replaceAll('_', '.');
  const name = `changelog.names.${key}`;
  return te(name) ? t('changelog.named', { version, name: t(name) }) : version;
}

function changes(key: string): string[] {
  return (tm(`changelog.versions.${key}`) as Parameters<typeof rt>[0][]).map((change) =>
    rt(change),
  );
}

onMounted(() => dialog.value?.showModal());

function onCancel(event: Event): void {
  event.preventDefault();
  emit('done');
}
</script>

<template>
  <dialog
    ref="dialog"
    class="changelog"
    :aria-label="t('changelog.title')"
    @cancel="onCancel"
    @keydown.stop
  >
    <h1>{{ t('changelog.title') }}</h1>
    <div v-scroll-cue class="versions blocky-scroll">
      <section v-for="version in versions" :key="version.key">
        <template v-if="version.icon">
          <BlockIcon
            v-if="'block' in version.icon"
            class="version-icon"
            :block="version.icon.block"
            :skin="workshopSkin"
            :size="ICON_SIZE"
          />
          <PixelArt v-else class="version-icon" :image="version.icon.art" :size="ICON_SIZE" />
        </template>
        <h2>{{ version.heading }}</h2>
        <ul>
          <li v-for="change in changes(version.key)" :key="change">{{ change }}</li>
        </ul>
      </section>
    </div>
    <button type="button" class="blocky-button" autofocus @click="emit('done')">
      {{ t('changelog.done') }}
    </button>
  </dialog>
</template>

<style scoped>
/* Only the list scrolls, so the title and Done stay in view and the focused Done button never
   pulls the list down to its end. */
.changelog[open] {
  display: flex;
  flex-direction: column;
}

.changelog {
  box-sizing: border-box;
  /* The title shrinks to fit a narrow phone. */
  container-type: inline-size;
  width: min(640px, calc(var(--safe-width) - 32px));
  max-height: calc(var(--safe-height) * 0.8);
  padding: 22px 26px;
  border: 3px solid #000;
  border-radius: 0;
  background: rgba(20, 20, 24, 0.96);
  box-shadow: inset 0 0 0 2px #555;
  color: #fff;
  font: 26px var(--font-retro);
  text-align: left;
}

.changelog::backdrop {
  background: rgba(0, 0, 0, 0.6);
}

/* Keeps the icons off the scrollbar. */
.versions {
  min-height: 0;
  padding-right: 8px;
}

h1 {
  margin: 0 0 12px;
  color: #ff3b2f;
  font: min(48px, 14cqi) var(--font-pixel);
  text-shadow: 4px 4px #5c1410;
}

h2 {
  margin: 0 0 6px;
  color: #ffe14d;
  font-size: 26px;
  font-weight: normal;
}

/* On the right, with the heading and the changes flowing around it. */
.version-icon {
  float: right;
  margin: 4px 0 8px 16px;
}

section {
  display: flow-root;
}

ul {
  margin: 0 0 14px;
  padding-left: 24px;
}

button {
  flex: none;
  align-self: flex-end;
  margin: 18px 0 0;
  padding: 4px 28px;
}

/*
 * On a low screen (a phone on its side) the dialog takes the height, with the title and Done in
 * one row above the list, and the text a little smaller, so more of it is read at once.
 */
@media (max-height: 500px) and (orientation: landscape) {
  .changelog[open] {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) auto;
  }

  .changelog {
    height: calc(var(--safe-height) - 16px);
    max-height: none;
    padding: 12px 18px 14px;
    font-size: 22px;
  }

  h1 {
    align-self: center;
    margin: 0;
    font-size: 26px;
  }

  h2 {
    font-size: 22px;
  }

  .versions {
    grid-column: 1 / -1;
    margin-top: 10px;
  }

  button {
    grid-row: 1;
    grid-column: 2;
    align-self: center;
    margin: 0;
    padding: 2px 22px;
  }
}
</style>
