<script setup lang="ts">
import {
  instanceCount,
  MAX_DESCRIPTION_LENGTH,
  MAX_LABEL_LENGTH,
  moduleFragment,
  moduleName,
  World,
} from '@ruda/core';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Game } from '../game/game';
import { refusalNotice } from '../game/refusals';
import { isArrowKey, moveFocus } from '../input/focusNavigation';
import { useKeyHelp, type KeyRow } from '../input/keyHelp';
import { drawWorldPreview } from '../renderer/preview';
import type { Skin } from '../renderer/skins/skin';

const KEYS: readonly KeyRow[] = [
  ['moduleCards', 'arrows'],
  ['holdModule', 'Enter'],
  ['showTemplate', 'T'],
  ['showUses', 'U'],
  ['dissolveModule', 'delete'],
  ['nextControl', 'Tab'],
  ['close', 'E', 'Esc'],
  ['help', '?'],
];

const props = defineProps<{
  game: Game;
  skin: Skin;
  /** The module chosen when the panel was last open, chosen again if it still exists. */
  chosen: number | undefined;
}>();
const emit = defineEmits<{ choose: [module: number]; hold: [module: number]; close: [] }>();
const { t } = useI18n();
const panel = useTemplateRef<HTMLElement>('panel');
const detailPreview = useTemplateRef<HTMLCanvasElement>('detailPreview');
const nameField = useTemplateRef<HTMLInputElement>('nameField');

useKeyHelp(() => KEYS);

/** Bumped after a name or a description is saved, so the list shows the world as it is now. */
const revision = ref(0);

const modules = computed(() => {
  void revision.value;
  const { blocks } = props.game;
  return (
    [...blocks.modules]
      // Ids only grow, so the newest module comes first.
      .sort((a, b) => b.id - a.id)
      .map((source) => ({
        id: source.id,
        name: moduleName(blocks, source.id) ?? '',
        size: `${source.width} × ${source.height}`,
        uses: instanceCount(blocks, source.id),
        description: blocks.description(source.id) ?? '',
      }))
  );
});

const selectedId = ref(
  modules.value.find((module) => module.id === props.chosen)?.id ?? modules.value[0]?.id,
);
const selected = computed(() => modules.value.find((module) => module.id === selectedId.value));
/** The description being edited for the selected module; saved when it loses the focus. */
const draft = ref(selected.value?.description ?? '');

/** Typed or pasted text as a description: Unix line ends, tabs as spaces, no other controls. */
function cleanDescription(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[^\P{Cc}\n]/gu, '')
    .trim();
}

function saveDraft(): void {
  const module = selected.value;
  if (!module) return;
  const text = cleanDescription(draft.value);
  draft.value = text;
  if (text === module.description) return;
  props.game.describeModule(module.id, text);
  revision.value++;
}

/** The name being typed in place of the title, while it is edited. */
const nameDraft = ref<string>();
/** Why the name being typed cannot be kept (it is empty or another module has it). */
const nameError = ref<string>();

async function editName(): Promise<void> {
  nameDraft.value = selected.value?.name ?? '';
  nameError.value = undefined;
  await nextTick();
  nameField.value?.select();
}

/**
 * The name is the label in the template's top left cell, so renaming edits that label. A name
 * that cannot be kept (empty, or another module's) stays in the field with the reason under
 * it while the player goes on in the panel (`keepRefused`); otherwise it is given up, and the
 * game says why.
 */
function saveName(keepRefused = false): boolean {
  const module = selected.value;
  const text = nameDraft.value?.replace(/\p{Cc}/gu, '').trim();
  if (!module || text === undefined || text === module.name) {
    nameDraft.value = undefined;
    return true;
  }
  const refusal = props.game.renameRefusal(module.id, text);
  const message = refusal && refusalNotice(refusal, nameOfModule);
  if (keepRefused && message) {
    nameError.value = t(message.key, message.values ?? {});
    return false;
  }
  nameDraft.value = undefined;
  props.game.renameModule(module.id, text);
  revision.value++;
  return true;
}

function nameOfModule(id: number): string {
  return modules.value.find((module) => module.id === id)?.name ?? '';
}

function cancelName(): void {
  nameDraft.value = undefined;
  // The field is gone; the focus goes back to the chosen card instead of the page.
  selectedCard()?.focus();
}

function selectedCard(): HTMLElement | undefined {
  return cards().find((card) => card.classList.contains('selected'));
}

function select(module: number): void {
  if (module === selectedId.value) return;
  saveName();
  saveDraft();
  selectedId.value = module;
  emit('choose', module);
  draft.value = selected.value?.description ?? '';
}

function close(): void {
  saveName();
  saveDraft();
  emit('close');
}

function hold(module: number): void {
  saveName();
  saveDraft();
  emit('hold', module);
}

/** Closes the panel and brings the module's template into view, to be edited there. */
function showTemplate(module: number): void {
  saveName();
  saveDraft();
  props.game.showTemplate(module);
  emit('close');
}

/** Closes the panel and brings every copy of the module into view, flashing. */
function showUses(module: number): void {
  saveName();
  saveDraft();
  props.game.showUses(module);
  emit('close');
}

/** Dissolves the chosen module, keeping its blocks; the next one is chosen instead. */
function dissolveModule(module: number): void {
  saveName();
  saveDraft();
  const index = modules.value.findIndex(({ id }) => id === module);
  if (!props.game.dissolveModule(module)) return;
  revision.value++;
  const next = modules.value[Math.min(index, modules.value.length - 1)];
  selectedId.value = next?.id;
  if (next) emit('choose', next.id);
  draft.value = next?.description ?? '';
  // The card that took its place is chosen, so it takes the focus (focusing a card chooses it).
  void nextTick(() => (cards()[Math.min(index, cards().length - 1)] ?? focusables()[0])?.focus());
}

/** A module's source as it is now, drawn into the canvas. */
function drawPreview(canvas: HTMLCanvasElement, module: number): void {
  const fragment = moduleFragment(props.game.blocks, module);
  if (!fragment) return;
  const world = new World();
  for (const [x, y, block] of fragment.blocks) world.set(x, y, block);
  drawWorldPreview(canvas, world, props.skin, {
    x: 0,
    y: 0,
    width: fragment.width,
    height: fragment.height,
  });
}

watch(selectedId, async (module) => {
  await nextTick();
  if (detailPreview.value && module !== undefined) drawPreview(detailPreview.value, module);
});

function cards(): HTMLElement[] {
  return [...(panel.value?.querySelectorAll<HTMLElement>('.card') ?? [])];
}

/** Everything in the panel that takes the focus, in order; Tab goes round them and stays in. */
function focusables(): HTMLElement[] {
  const all = panel.value?.querySelectorAll<HTMLElement>('button, input, textarea') ?? [];
  return [...all].filter((element) => !element.hasAttribute('disabled'));
}

function tabAround(backwards: boolean): void {
  const all = focusables();
  if (all.length === 0) return;
  const current = all.indexOf(document.activeElement as HTMLElement);
  const step = backwards ? -1 : 1;
  const next = current === -1 ? 0 : (current + step + all.length) % all.length;
  all[next]?.focus();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const typing =
    event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
  if (event.target === nameField.value && (event.key === 'Escape' || event.key === 'Enter')) {
    // Esc gives up the new name, Enter keeps it; neither closes the panel.
    event.preventDefault();
    if (event.key === 'Escape' || saveName(true)) cancelName();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    close();
  } else if (event.key === 'Tab') {
    event.preventDefault();
    tabAround(event.shiftKey);
  } else if (typing) {
    // Every other key is part of the text.
  } else if (event.code === 'KeyE') {
    event.preventDefault();
    close();
  } else if (isArrowKey(event.key)) {
    event.preventDefault();
    moveFocus(cards(), event.key);
  } else if (event.code === 'KeyT' && selectedId.value !== undefined) {
    event.preventDefault();
    showTemplate(selectedId.value);
  } else if (event.code === 'KeyU' && selected.value && selected.value.uses > 0) {
    event.preventDefault();
    showUses(selected.value.id);
  } else if (event.key === 'Delete' && selected.value && selected.value.uses === 0) {
    event.preventDefault();
    dissolveModule(selected.value.id);
  } else if (event.key === 'Enter' && document.activeElement?.classList.contains('card')) {
    event.preventDefault();
    if (selectedId.value !== undefined) hold(selectedId.value);
  }
}

// The game's own keys are off while the panel is open (see WorldScreen), so it needs no guard.
onMounted(async () => {
  window.addEventListener('keydown', onKeyDown);
  await nextTick();
  for (const canvas of panel.value?.querySelectorAll<HTMLCanvasElement>('canvas.thumb') ?? []) {
    drawPreview(canvas, Number(canvas.dataset['preview']));
  }
  if (detailPreview.value && selectedId.value !== undefined) {
    drawPreview(detailPreview.value, selectedId.value);
  }
  (selectedCard() ?? focusables()[0])?.focus();
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div class="shade" @click.self="close">
    <section ref="panel" class="panel" role="dialog" :aria-label="t('modules.title')">
      <h1>{{ t('modules.title') }}</h1>

      <div v-if="modules.length === 0" class="empty">
        <p>{{ t('modules.empty') }}</p>
        <p class="hint">{{ t('modules.how') }}</p>
      </div>
      <div v-else class="body blocky-scroll">
        <ul class="grid blocky-scroll">
          <li v-for="module in modules" :key="module.id">
            <button
              type="button"
              class="card"
              :class="{ selected: module.id === selectedId }"
              :aria-pressed="module.id === selectedId"
              @focus="select(module.id)"
              @click="select(module.id)"
              @dblclick="hold(module.id)"
            >
              <canvas class="thumb" :data-preview="module.id" />
              <span class="name">{{ module.name }}</span>
              <span class="meta">
                {{ module.size }} · {{ t('modules.uses', { count: module.uses }, module.uses) }}
              </span>
            </button>
          </li>
        </ul>

        <div v-if="selected" class="detail blocky-scroll">
          <canvas ref="detailPreview" class="large" />
          <template v-if="nameDraft !== undefined">
            <input
              ref="nameField"
              v-model="nameDraft"
              class="title name-field"
              :maxlength="MAX_LABEL_LENGTH"
              :aria-label="t('modules.rename')"
              @input="nameError = undefined"
              @blur="saveName(true)"
            />
            <p v-if="nameError" class="name-error" role="alert">{{ nameError }}</p>
          </template>
          <button
            v-else
            type="button"
            class="title name-button"
            :data-tip="t('modules.rename')"
            @click="editName"
          >
            {{ selected.name }}
          </button>
          <p class="meta">
            {{ selected.size }} ·
            {{ t('modules.uses', { count: selected.uses }, selected.uses) }}
          </p>
          <label class="description">
            <span>{{ t('modules.description') }}</span>
            <textarea
              v-model="draft"
              rows="4"
              :maxlength="MAX_DESCRIPTION_LENGTH"
              :placeholder="t('modules.describe')"
              @blur="saveDraft"
            />
          </label>
        </div>
      </div>

      <footer>
        <template v-if="selected">
          <button type="button" class="blocky-button" @click="hold(selected.id)">
            {{ t('modules.place') }}
          </button>
          <button type="button" class="blocky-button" @click="showTemplate(selected.id)">
            {{ t('modules.showTemplate') }}
          </button>
          <span class="tip-above" :data-tip="selected.uses > 0 ? undefined : t('modules.noUses')">
            <button
              type="button"
              class="blocky-button"
              :disabled="selected.uses === 0"
              @click="showUses(selected.id)"
            >
              {{ t('modules.showUses') }}
            </button>
          </span>
          <span
            class="tip-above"
            :data-tip="
              selected.uses > 0
                ? t('modules.dissolveUsed', { count: selected.uses })
                : t('modules.dissolveTip')
            "
          >
            <button
              type="button"
              class="blocky-button"
              :disabled="selected.uses > 0"
              @click="dissolveModule(selected.id)"
            >
              {{ t('modules.dissolve') }}
            </button>
          </span>
        </template>
        <button type="button" class="blocky-button done" @click="close">
          {{ t('modules.done') }}
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.shade {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.55);
  font-family: var(--font-retro);
}

.panel {
  /* Room beside a scrolling column for the name's frame, which reaches out into the margin. */
  --title-room: calc(3px + 8px);

  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  box-sizing: border-box;
  width: min(1040px, 94vw);
  max-height: calc(100vh - 170px);
  padding: 16px 22px 18px;
  border: 4px solid #000;
  background: #2b2c31;
  box-shadow: inset 0 0 0 3px #45464d;
  color: #fff;
}

h1 {
  margin: 0 0 14px;
  font: 32px var(--font-pixel);
  text-align: center;
  text-shadow: 3px 3px #000;
}

.body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 20px;
  min-height: 0;
  /* Its columns scroll on their own; only a single column scrolls as a whole (see below). */
  overflow: visible;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  align-content: start;
  gap: 14px;
  min-height: 0;
  margin: 0;
  padding: 6px;
  list-style: none;
}

.card {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 6px;
  border: 3px solid #000;
  background: #1d1e22;
  color: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.card:hover,
.card:focus-visible {
  outline: 3px solid #7b85c6;
  outline-offset: 0;
}

/* The chosen card is framed like the selected hotbar slot. */
.card.selected {
  outline: 4px solid #fff;
  outline-offset: 0;
}

.thumb {
  width: 100%;
  aspect-ratio: 4 / 3;
}

.name {
  overflow: hidden;
  font-size: 24px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  margin: 0;
  color: #aaa;
  font-size: 20px;
}

.detail {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  /* Scrolls on a short screen once the preview and the description give way no further. */
  overflow: hidden auto;
  margin-inline: calc(-1 * var(--title-room));
  padding-inline: var(--title-room);
}

/* Only the preview and the description give way when the panel is short. */
.detail > * {
  flex-shrink: 0;
}

.detail > .large {
  flex-shrink: 1;
  min-height: 80px;
}

.detail > .description {
  flex-shrink: 1;
  min-height: 0;
}

.large {
  width: 100%;
  height: 170px;
  border: 3px solid #000;
}

.description {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: #ccc;
  font-size: 20px;
}

/*
 * The title is the module's name; clicking it edits the name right there. It is set in the
 * retro font, which has both cases, so a name reads as it was typed. The frame around it (shown
 * on hover and while editing) sits out in the margin, so the text lines up with the preview and
 * the lines below, and stays put when the field opens.
 */
.title {
  --title-inset: calc(3px + 8px);

  box-sizing: border-box;
  width: calc(100% + 2 * var(--title-inset));
  height: 44px;
  margin: 6px calc(-1 * var(--title-inset)) 0;
  padding: 0 8px;
  border: 3px solid transparent;
  background: none;
  color: #fff;
  font: 34px/38px var(--font-retro);
  text-align: left;
}

.name-button {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: text;
}

.name-button:hover,
.name-button:focus-visible {
  border-color: #45464d;
  outline: none;
}

/* Under the name field, in the orange of the game's warnings. */
.name-error {
  margin: 0;
  color: #ffb74d;
  font-size: 20px;
}

/* Selected text in the fields takes the buttons' blue, not the browser's. */
.name-field::selection,
textarea::selection {
  background: #7b85c6;
  color: #fff;
}

.name-field {
  border-color: #000;
  background: #1d1e22;
  outline: 3px solid #7b85c6;
  outline-offset: 0;
}

/*
 * Grows with the text (where the browser can) up to a limit, then scrolls with a slim scrollbar
 * in the game's look that sits inside the field's frame.
 */
textarea {
  box-sizing: border-box;
  flex: 1;
  width: 100%;
  min-height: 92px;
  max-height: 260px;
  padding: 6px 8px;
  border: 3px solid #000;
  background: #1d1e22;
  color: #fff;
  font: 22px/1.15 var(--font-retro);
  resize: none;
  field-sizing: content;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

textarea::placeholder {
  color: #77787f;
}

textarea:focus {
  outline: 3px solid #7b85c6;
  outline-offset: 0;
}

textarea::-webkit-scrollbar {
  width: 12px;
}

textarea::-webkit-scrollbar-track {
  background: #15161a;
}

textarea::-webkit-scrollbar-thumb {
  border: 2px solid #15161a;
  background: #6f6f6f;
  box-shadow:
    inset -2px -2px 0 #444,
    inset 2px 2px 0 #a0a0a0;
}

textarea::-webkit-scrollbar-thumb:hover {
  background: #7b85c6;
  box-shadow:
    inset -2px -2px 0 #4a528a,
    inset 2px 2px 0 #a9b1ee;
}

@supports (-moz-appearance: none) {
  textarea {
    scrollbar-color: #6f6f6f #15161a;
    scrollbar-width: thin;
  }
}

footer {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
}

footer .blocky-button {
  min-width: 160px;
}

/* Done stands apart from what is done with the chosen module. */
footer .done {
  margin-left: auto;
}

.empty {
  text-align: center;
  font-size: 22px;
}

.hint {
  margin: 4px 0 0;
  color: #aaa;
  font-size: 18px;
}

/* One column on a narrow screen: the list and the chosen module scroll together. */
@media (max-width: 760px) {
  .body {
    grid-template-columns: 1fr;
    overflow: hidden auto;
    margin-inline: calc(-1 * var(--title-room));
    padding-inline: var(--title-room);
  }

  .grid,
  .detail {
    min-height: auto;
    overflow: visible;
  }

  .detail > .large,
  .detail > .description {
    flex-shrink: 0;
  }
}
</style>
