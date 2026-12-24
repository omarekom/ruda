<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { focusHoveredButton, isArrowKey, moveFocus } from '../input/focusNavigation';
import { useKeyHelp, type KeyRow } from '../input/keyHelp';
import { installWay, promptInstall } from '../install';
import { readPreferences, writePreference } from '../preferences';
import { lightRing } from '../start/lightRing';
import { theme, worldSkin } from '../theme';
import { APP_VERSION, CHANGELOG_VERSION } from '../version';
import AboutDialog from './AboutDialog.vue';
import ChangelogDialog from './ChangelogDialog.vue';
import InstallDialog from './InstallDialog.vue';
import LiveWorld from './LiveWorld.vue';
import PixelIcon from './PixelIcon.vue';
import SoundToggle from './SoundToggle.vue';
import ThemeToggle from './ThemeToggle.vue';

const emit = defineEmits<{ play: []; worlds: [] }>();
const { t } = useI18n();

const KEYS: readonly KeyRow[] = [
  ['buttons', 'arrows', 'Tab'],
  ['choose', 'Enter'],
  ['help', '?'],
];
useKeyHelp(() => KEYS);

const backdrop = lightRing();
const showAbout = ref(false);
const showChangelog = ref(false);
/** Until the player opens this version's changelog, a dot on the version label says it is new. */
const changelogSeen = ref(readPreferences().changelogSeen === CHANGELOG_VERSION);

const showInstall = ref(false);

/** The browser's own prompt where it offers one, else the steps for Apple's Home Screen. */
function install(): void {
  if (installWay.value === 'prompt') promptInstall();
  else showInstall.value = true;
}

function openChangelog(): void {
  showChangelog.value = true;
  changelogSeen.value = true;
  writePreference('changelogSeen', CHANGELOG_VERSION);
}
const screen = useTemplateRef<HTMLElement>('screen');

function onKeyDown(event: KeyboardEvent): void {
  if (showAbout.value || showChangelog.value || showInstall.value || !isArrowKey(event.key)) {
    return;
  }
  event.preventDefault();
  const buttons = screen.value?.querySelectorAll<HTMLElement>(
    '.buttons button, .corner button, .bottom-left button, .bottom-right button',
  );
  moveFocus([...(buttons ?? [])], event.key);
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <main ref="screen" class="start" :data-theme="theme" @pointerover="focusHoveredButton">
    <LiveWorld class="backdrop" :world="backdrop" :skin="worldSkin" :cell-size="56" :speed="0.4" />
    <div class="content">
      <h1 class="logo">{{ t('app.title') }}</h1>
      <span class="tagline">{{ t('start.tagline') }}</span>
      <div class="buttons">
        <button type="button" class="blocky-button play" @click="emit('play')">
          {{ t('start.play') }}
        </button>
        <button type="button" class="blocky-button" @click="emit('worlds')">
          {{ t('start.worlds') }}
        </button>
      </div>
    </div>
    <!-- After the menu in the page, so Tab reaches Play first and the toggles last. -->
    <div class="corner"><SoundToggle /><ThemeToggle /></div>
    <div class="bottom-left">
      <button type="button" class="slot-button" @click="showAbout = true">
        {{ t('about.open') }}
      </button>
      <button
        type="button"
        class="slot-button"
        :aria-label="t(changelogSeen ? 'changelog.open' : 'changelog.openNew')"
        @click="openChangelog"
      >
        v{{ APP_VERSION }}
        <span v-if="!changelogSeen" class="new-dot" />
      </button>
    </div>
    <div v-if="installWay" class="bottom-right">
      <button type="button" class="slot-button install-button" @click="install">
        <PixelIcon name="download" />
        {{ t('install.open') }}
      </button>
    </div>
    <AboutDialog v-if="showAbout" @done="showAbout = false" />
    <InstallDialog v-if="showInstall" @done="showInstall = false" />
    <ChangelogDialog v-if="showChangelog" @done="showChangelog = false" />
  </main>
</template>

<style scoped>
.start {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: #1d1f24;
}

.backdrop {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.corner {
  position: absolute;
  top: calc(14px + var(--safe-top));
  right: calc(14px + var(--safe-right));
  display: flex;
  gap: 8px;
}

.bottom-left {
  position: absolute;
  bottom: calc(14px + var(--safe-bottom));
  left: calc(14px + var(--safe-left));
  display: flex;
  align-items: center;
  gap: 8px;
}

.bottom-right {
  position: absolute;
  right: calc(14px + var(--safe-right));
  bottom: calc(14px + var(--safe-bottom));
  display: flex;
}

.slot-button {
  position: relative;
  align-self: stretch;
  padding: 0 12px;
  border: 3px solid #000;
  border-radius: 0;
  background: rgba(20, 20, 24, 0.7);
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.16);
  color: rgba(255, 255, 255, 0.7);
  font: 22px var(--font-retro);
  cursor: pointer;
}

.slot-button:hover {
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.4);
}

.slot-button:active {
  background: rgba(20, 20, 24, 0.9);
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.55);
}

.install-button {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #ffe14d;
}

.install-button .pixel-icon {
  font-size: 18px;
}

/* A square pixel on the label's corner, in the tagline's yellow. */
.new-dot {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 8px;
  height: 8px;
  border: 2px solid #000;
  background: #ffe14d;
}

.slot-button:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 2px;
}

/* A white ring disappears against the daylight backdrop. */
.start[data-theme='light'] .slot-button:focus-visible {
  outline-color: #000;
  background: rgba(20, 20, 24, 0.95);
  color: #fff;
}

/*
 * The menu is centred between a band along the top, where the toggles sit, and one along the
 * bottom, where About and the version sit, so it never runs into them, however low the screen.
 * The logo and the buttons shrink with a low screen to fit between them.
 */
.content {
  --corner-band: 64px;
  --logo-size: min(120px, 18dvh);

  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: min(18px, 3dvh);
  box-sizing: border-box;
  height: 100%;
  padding: calc(var(--corner-band) + var(--safe-top)) calc(24px + var(--safe-right))
    calc(var(--corner-band) + var(--safe-bottom)) calc(24px + var(--safe-left));
  pointer-events: none;
}

.content > * {
  pointer-events: auto;
}

.logo {
  margin: 0;
  color: #ff3b2f;
  font: var(--logo-size) var(--font-pixel);
  letter-spacing: 8px;
  line-height: 1;
  text-shadow:
    8px 8px 0 #5c1410,
    0 0 60px rgba(255, 59, 47, 0.35);
}

/*
 * Pushed right towards the logo's corner, but by no more than half the menu's width, so on a
 * narrow screen it wraps into a centred block instead of running off the right edge.
 */
.tagline {
  margin: calc(var(--logo-size) * -0.28) 0 0 min(var(--logo-size) * 3, 50%);
  color: #ffe14d;
  text-align: center;
  text-wrap: balance;
  font: 26px var(--font-retro);
  text-shadow: 2px 2px #3b2a00;
  transform: rotate(-12deg);
  animation: pulse 0.6s infinite alternate ease-in-out;
  pointer-events: none;
}

@keyframes pulse {
  to {
    transform: rotate(-12deg) scale(1.1);
  }
}

.buttons {
  display: grid;
  gap: min(10px, 2dvh);
  width: min(420px, calc(var(--safe-width) - 48px));
  margin-top: min(12px, 2dvh);
}

.buttons .blocky-button {
  padding: min(8px, 1.5dvh);
}

.buttons .play {
  font-size: min(38px, 9dvh);
}

@media (prefers-reduced-motion: reduce) {
  .tagline {
    animation: none;
  }
}

@media (max-width: 800px) {
  .content {
    --logo-size: min(72px, 18dvh);
  }
}
</style>
