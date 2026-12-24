<script setup lang="ts">
import { HISTORY_LIMIT, moduleName, serializeWorld, Simulation, type Refusal } from '@ruda/core';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
  watchEffect,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { sound } from '../audio/sound';
import { Game, type LabelPlacement } from '../game/game';
import { actionBarShown, createHotbarState, type HotbarSpan } from '../game/hotbar';
import type { OpenWorld } from '../game/openWorld';
import type { Notice } from '../game/notice';
import { refusalNotice } from '../game/refusals';
import { useKeyHelp, type KeyRow, type KeySection } from '../input/keyHelp';
import { primeKeyboard } from '../input/keyboardPrime';
import { touchUi } from '../input/touchUi';
import { enterFullscreen, exitFullscreen, fullscreen, fullscreenAvailable } from '../fullscreen';
import { keepWorldsStored } from '../install';
import { NEW_WORLD_CELL_SIZE, type Insets } from '../renderer/camera';
import type { WorldStore } from '../storage/worldStore';
import { worldSkin } from '../theme';
import ConfirmDialog from './ConfirmDialog.vue';
import DebugHud from './DebugHud.vue';
import GameHud from './GameHud.vue';
import InstallDialog from './InstallDialog.vue';
import LabelEditor from './LabelEditor.vue';
import ModulesPanel from './ModulesPanel.vue';

const AUTOSAVE_INTERVAL_MS = 30_000;
const VIEW_KEYS: KeySection = {
  section: 'view',
  rows: [
    ['move', 'WASD', 'arrows'],
    ['zoom', '+', '−'],
    ['fitAll', 'Shift+F'],
  ],
};
const MODULE_KEYS: KeySection = {
  section: 'modules',
  rows: [
    ['modules', 'E'],
    ['lastModule', 'Shift+E'],
  ],
};
const GAME_SECTION: KeySection = {
  section: 'game',
  rows: [
    ['undo', 'Z'],
    ['redo', 'Shift+Z'],
    ['save', 'Ctrl+S'],
    ['debug', '/'],
    ['help', '?'],
  ],
};
const BUILD_KEYS: readonly KeySection[] = [
  VIEW_KEYS,
  {
    section: 'building',
    rows: [
      ['use', 'space'],
      ['break', 'delete'],
      ['turn', 'R'],
      ['label', 'T'],
      ['slot', '1–9', '0'],
    ],
  },
  {
    section: 'selecting',
    rows: [
      ['select', 'shiftDrag'],
      ['selectCursor', 'Q'],
      ['paste', 'Ctrl+V'],
    ],
  },
  // A double-click on a copy works only while building; working on areas, the left button selects.
  { ...MODULE_KEYS, rows: [...MODULE_KEYS.rows, ['openTemplate', 'doubleClick']] },
  { ...GAME_SECTION, rows: [...GAME_SECTION.rows, ['menu', 'Esc']] },
];
const SELECT_KEYS: readonly KeySection[] = [
  VIEW_KEYS,
  {
    section: 'selecting',
    rows: [
      ['select', 'shiftDrag'],
      ['selectCursor', 'Q'],
      ['moveArea', 'leftDrag'],
      ['resizeArea', 'leftDrag'],
      ['dropArea', 'Esc', 'rightClick'],
      ['build', '1–9', '0'],
    ],
  },
  {
    section: 'areaCommands',
    rows: [
      ['copy', 'Ctrl+C'],
      ['cut', 'Ctrl+X'],
      ['paste', 'Ctrl+V'],
      ['rotateArea', 'R'],
      ['makeModule', 'M'],
      ['deleteArea', 'delete'],
    ],
  },
  MODULE_KEYS,
  GAME_SECTION,
];
const DEBUG_KEYS: KeySection = {
  section: 'debug',
  rows: [
    ['pause', 'P'],
    ['step', '.'],
    ['panels', 'I', 'C'],
  ],
};
const MENU_KEYS: readonly KeyRow[] = [
  ['buttons', 'arrows'],
  ['volume', '←', '→'],
  ['choose', 'Enter'],
  ['resume', 'Esc'],
  ['help', '?'],
];
/** How far beside the hotbar the bottom edge still does not scroll. */
const HOTBAR_EDGE_MARGIN_PX = 64;

const props = defineProps<{ store: WorldStore; world: OpenWorld }>();
const emit = defineEmits<{ startScreen: [] }>();
const { t } = useI18n();

const simulation = new Simulation(props.world.world);
const hotbar = reactive(createHotbarState());
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
/** Edits not yet in the world's real save. */
const dirty = ref(props.world.restored);
/** The browser tab names the world, with a dot in front while it has unsaved edits. */
const pageTitle = document.title;
watchEffect(() => {
  document.title = `${dirty.value ? '• ' : ''}${props.world.name} · ${pageTitle}`;
});

/** Edits not yet in the recovery copy. */
let recoveryStale = false;
const saving = ref(false);
const notice = ref<Notice>();
/** Whether the player is asked about unsaved changes before leaving for the start screen. */
const leaving = ref(false);
/** The steps to add Ruda to the Home Screen, where that is the only way to the whole screen. */
const showInstall = ref(false);
const menuOpen = ref(false);
const modulesOpen = ref(false);
/** The module last chosen in the modules panel, chosen again when it opens. */
const panelModule = ref<number>();
const debugOn = ref(false);
/** Debug mode's own control over time; without it the game runs at normal speed. */
const debugPaused = ref(false);
const debugSpeed = ref(1);
const game = shallowRef<Game>();
/** The label being written or edited, while its editor is open. */
const editingLabel = shallowRef<{
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly placement: LabelPlacement;
}>();
let autosaveTimer: ReturnType<typeof setInterval> | undefined;

const paused = computed(() => menuOpen.value || (debugOn.value && debugPaused.value));
const speed = computed(() => (debugOn.value ? debugSpeed.value : 1));
const inputEnabled = computed(
  () => !menuOpen.value && !modulesOpen.value && !leaving.value && editingLabel.value === undefined,
);

useKeyHelp(() => {
  if (menuOpen.value) return MENU_KEYS;
  const keys = actionBarShown(hotbar) ? SELECT_KEYS : BUILD_KEYS;
  return debugOn.value ? [...keys, DEBUG_KEYS] : keys;
});

watch(worldSkin, (next) => game.value?.setSkin(next));
watch(paused, (next) => {
  if (game.value) game.value.paused = next;
});
watch(speed, (next) => {
  if (game.value) game.value.speed = next;
});
watch(inputEnabled, (next) => game.value?.setInputEnabled(next));

/** Kept here too, since the hotbar can report before the game exists. */
let bottomEdgeGap: readonly [number, number] | undefined;
let covered: Insets | undefined;

function onHotbarSpan(span: HotbarSpan): void {
  bottomEdgeGap = [span.left - HOTBAR_EDGE_MARGIN_PX, span.right + HOTBAR_EDGE_MARGIN_PX];
  if (game.value) game.value.bottomEdgeGap = bottomEdgeGap;
}

function onCovered(insets: Insets): void {
  covered = insets;
  if (game.value) game.value.covered = insets;
}

/** Turning debug mode off returns time to normal. */
function toggleDebug(): void {
  debugOn.value = !debugOn.value;
  debugPaused.value = false;
  debugSpeed.value = 1;
}

function serialize(): string {
  return serializeWorld(simulation.blocks, props.world.name, props.world.created);
}

function showNotice(key: string, options: Pick<Notice, 'values' | 'warning'> = {}): void {
  notice.value = { key, ...options, at: Date.now() };
}

/**
 * Flashes what undo or redo did, so a key pressed by mistake does not go unnoticed. When
 * there is nothing left, the warning says why: no edits at all, or only older ones dropped.
 * An area edit that time has changed since is dropped with a warning of its own.
 */
function undoOrRedo(action: 'undo' | 'redo'): void {
  const current = game.value;
  if (!current) return;
  if (action === 'undo' ? current.undo() : current.redo()) {
    showNotice(action === 'undo' ? 'game.history.undone' : 'game.history.redone');
  } else if (current.historyStopped) {
    showNotice('game.history.changedSince', { warning: true });
  } else if (action === 'redo') {
    showNotice('game.history.redoNothing', { warning: true });
  } else if (current.undoLimitReached) {
    showNotice('game.history.undoLimit', { values: { count: HISTORY_LIMIT }, warning: true });
  } else {
    showNotice('game.history.undoNothing', { warning: true });
  }
}

/** The label tool says what to do next, as there is no cursor to show it. */
function toggleLabelTool(): void {
  game.value?.toggleLabelTool();
  if (hotbar.labelArmed) showNotice('game.label.tapToWrite');
}

/** Where the browser cannot show the page on the whole screen, it shows how to get there. */
function toggleFullscreen(): void {
  if (!fullscreenAvailable) showInstall.value = true;
  else if (fullscreen.value) exitFullscreen();
  else enterFullscreen();
}

function fitAll(): void {
  if (game.value && !game.value.fitAll()) showNotice('game.view.empty', { warning: true });
}

function nameOf(module: number): string {
  return moduleName(simulation.blocks, module) ?? '';
}

function onRefused(refusal: Refusal): void {
  const message = refusalNotice(refusal, nameOf);
  if (message) showNotice(message.key, { ...message, warning: true });
}

/** Esc first lets go of what is in hand or selected; only then does it open the menu. */
function consumeEscape(): boolean {
  return game.value?.escape() ?? false;
}

function holdModule(module: number): void {
  modulesOpen.value = false;
  game.value?.holdModule(module);
}

function startLabelEdit(x: number, y: number, text: string): void {
  const current = game.value;
  if (!current) return;
  if (!current.labelsShown) {
    showNotice('game.label.zoomIn', { warning: true });
    return;
  }
  if (touchUi.value) {
    primeKeyboard();
    current.revealForTyping(x, y);
  }
  current.setEditingLabel([x, y]);
  editingLabel.value = { x, y, text, placement: current.labelPlacement(x, y) };
}

/** An empty text removes the label; undefined means the edit was cancelled. */
function finishLabelEdit(text: string | undefined): void {
  const target = editingLabel.value;
  editingLabel.value = undefined;
  game.value?.setEditingLabel(undefined);
  if (target) game.value?.finishLabelEdit(target.x, target.y, text);
}

function onEdit(): void {
  dirty.value = true;
  recoveryStale = true;
}

async function save(): Promise<boolean> {
  if (saving.value) return false;
  saving.value = true;
  let ok = false;
  try {
    await props.store.save(props.world.id, props.world.name, serialize());
    dirty.value = false;
    recoveryStale = false;
    ok = true;
  } catch {
    // Reported to the player through the notice.
  } finally {
    saving.value = false;
  }
  if (ok) {
    showNotice('game.saved');
    keepWorldsStored();
  } else showNotice('game.saveFailed', { warning: true });
  return ok;
}

async function autosave(): Promise<void> {
  if (!recoveryStale) return;
  recoveryStale = false;
  try {
    await props.store.saveRecovery(props.world.id, serialize());
  } catch {
    recoveryStale = true;
  }
}

function leave(): void {
  if (dirty.value) leaving.value = true;
  else emit('startScreen');
}

async function onLeaveChoice(choice: 'save' | 'discard' | 'cancel'): Promise<void> {
  leaving.value = false;
  if (choice === 'cancel') return;
  if (choice === 'save' && !(await save())) return;
  if (choice === 'discard') await props.store.discardRecovery(props.world.id);
  emit('startScreen');
}

/**
 * Undo and redo keys: Z or Ctrl+Z undoes, Shift+Z or Ctrl+Shift+Z redoes. Read from the typed
 * letter, so they follow the keyboard layout.
 */
function historyAction(event: KeyboardEvent): 'undo' | 'redo' | undefined {
  if (event.altKey || event.key.toLowerCase() !== 'z') return undefined;
  return event.shiftKey ? 'redo' : 'undo';
}

function onKeyDown(event: KeyboardEvent): void {
  const typing = event.target instanceof HTMLInputElement;
  const action = inputEnabled.value && !typing ? historyAction(event) : undefined;
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
    event.preventDefault();
    void save();
  } else if (action) {
    event.preventDefault();
    undoOrRedo(action);
  } else if (event.key === '/' && inputEnabled.value && !typing) {
    event.preventDefault();
    toggleDebug();
  } else if (isModulesKey(event) && inputEnabled.value && !typing) {
    event.preventDefault();
    if (!event.shiftKey) modulesOpen.value = true;
    else if (!game.value?.holdLastModule()) showNotice('modules.noneUsed', { warning: true });
  }
}

function isModulesKey(event: KeyboardEvent): boolean {
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
  return plain && event.code === 'KeyE';
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (dirty.value) event.preventDefault();
}

function onVisibilityChange(): void {
  if (document.hidden) void autosave();
}

onMounted(() => {
  if (!canvas.value) return;
  game.value = new Game(
    canvas.value,
    hotbar,
    simulation,
    worldSkin.value,
    {
      edit: onEdit,
      editLabel: startLabelEdit,
      refused: onRefused,
      notify: (key, values) => showNotice(key, { values }),
      warn: (key) => showNotice(key, { warning: true }),
    },
    sound,
  );
  if (simulation.blocks.blockCount === 0) game.value.camera.setCellSize(NEW_WORLD_CELL_SIZE);
  game.value.paused = paused.value;
  game.value.speed = speed.value;
  game.value.bottomEdgeGap = bottomEdgeGap;
  if (covered) game.value.covered = covered;
  game.value.start();
  autosaveTimer = setInterval(() => void autosave(), AUTOSAVE_INTERVAL_MS);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  game.value?.stop();
  clearInterval(autosaveTimer);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('beforeunload', onBeforeUnload);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  document.title = pageTitle;
});
</script>

<template>
  <div class="world-screen">
    <canvas ref="canvas" class="world" />
    <DebugHud
      v-if="debugOn && game"
      :game="game"
      :paused="debugPaused"
      :speed="debugSpeed"
      :active="inputEnabled"
      @pause="(next) => (debugPaused = next)"
      @speed="(next) => (debugSpeed = next)"
      @step="game.step()"
      @exit="toggleDebug"
    />
    <LabelEditor
      v-if="editingLabel"
      :text="editingLabel.text"
      :placement="editingLabel.placement"
      @done="finishLabelEdit"
    />
    <GameHud
      :hotbar="hotbar"
      :notice="notice"
      :blocked="leaving || modulesOpen"
      :debug-on="debugOn"
      :consume-escape="consumeEscape"
      @slot="(index) => game?.clickSlot(index)"
      @select-area="game?.toggleSelect()"
      @label-tool="toggleLabelTool"
      @undo="undoOrRedo('undo')"
      @redo="undoOrRedo('redo')"
      @save="void save()"
      @fit-all="fitAll"
      @command="(command) => game?.runAreaCommand(command)"
      @cancel="game?.escape()"
      @modules="modulesOpen = true"
      @menu="(open) => (menuOpen = open)"
      @debug="toggleDebug"
      @start="leave"
      @hotbar-span="onHotbarSpan"
      @covered="onCovered"
      @fullscreen="toggleFullscreen"
    />
    <ModulesPanel
      v-if="modulesOpen && game"
      :game="game"
      :skin="worldSkin"
      :chosen="panelModule"
      @choose="panelModule = $event"
      @hold="holdModule"
      @close="modulesOpen = false"
    />
    <ConfirmDialog
      v-if="leaving"
      blocky
      :message="t('editor.leavePrompt', { name: world.name })"
      :actions="[
        { value: 'cancel', label: t('dialog.cancel') },
        { value: 'discard', label: t('editor.discard') },
        { value: 'save', label: t('dialog.save'), primary: true },
      ]"
      cancel="cancel"
      @choose="onLeaveChoice"
    />
    <InstallDialog v-if="showInstall" @done="showInstall = false" />
  </div>
</template>

<style scoped>
.world-screen {
  position: relative;
  height: 100%;
  /* Nothing in it may scroll the page, not even a text field taking the focus near an edge. */
  overflow: clip;
}

.world {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}
</style>
