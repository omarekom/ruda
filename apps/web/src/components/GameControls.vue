<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { keyLabel, useKeyHelpBlocker } from '../input/keyHelp';
import { scrollByKey } from '../input/scrollKeys';
import { touchUi } from '../input/touchUi';
import { vScrollCue } from '../scrollCue';
import PixelIcon, { type IconName } from './PixelIcon.vue';

const emit = defineEmits<{ done: [] }>();
const { t } = useI18n();
const list = useTemplateRef<HTMLElement>('list');
const done = useTemplateRef<HTMLElement>('done');

useKeyHelpBlocker();

/** Enter and Escape close the dialog; the other keys scroll the list like a scrollable page. */
function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === 'Escape') {
    event.preventDefault();
    emit('done');
    return;
  }
  if (event.key === 'Tab') {
    // The Done button is the dialog's only tab stop; the page behind it stays out of reach.
    event.preventDefault();
    done.value?.focus();
    return;
  }
  if (list.value && scrollByKey(list.value, event.key)) event.preventDefault();
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));

type Section = readonly [section: string, rows: readonly (readonly [string, ...string[]])[]];

/** Each section lists actions (i18n keys under game.controls.actions) and the keys for them. */
const KEY_SECTIONS: readonly Section[] = [
  [
    'movement',
    [
      ['moveUp', 'W', '↑'],
      ['moveLeft', 'A', '←'],
      ['moveDown', 'S', '↓'],
      ['moveRight', 'D', '→'],
      ['pan', 'middleDrag'],
      ['edge', 'screenEdge'],
      ['zoom', 'wheel', '+', '−'],
      ['fitAll', 'Shift+F'],
    ],
  ],
  [
    'building',
    [
      ['place', 'leftClick', 'space'],
      ['break', 'rightClick', 'delete'],
      ['turn', 'R'],
      ['aim', 'leftDrag'],
      ['wireLine', 'leftDrag'],
      ['label', 'T', 'leftHold'],
    ],
  ],
  [
    'using',
    [
      ['lever', 'leftClick', 'space'],
      ['button', 'leftClick', 'space'],
      ['delay', 'leftClick', 'space'],
    ],
  ],
  [
    'game',
    [
      ['menu', 'Esc'],
      ['save', 'Ctrl+S'],
      ['debug', '/'],
      ['pause', 'P'],
      ['step', '.'],
      ['undo', 'Z'],
      ['redo', 'Shift+Z'],
    ],
  ],
  [
    'selecting',
    [
      ['selectDrag', 'shiftDrag'],
      ['selectCursor', 'Q'],
      ['moveArea', 'leftDrag'],
      ['resizeArea', 'leftDrag'],
      ['copy', 'Ctrl+C'],
      ['cut', 'Ctrl+X'],
      ['paste', 'Ctrl+V'],
      ['rotateArea', 'R'],
      ['makeModule', 'M'],
      ['deleteArea', 'delete'],
      ['dropArea', 'Esc', 'rightClick'],
      ['modules', 'E'],
      ['lastModule', 'Shift+E'],
      ['moduleName', 'T'],
      ['openTemplate', 'doubleClick'],
    ],
  ],
  ['hotbar', [['slot', '1–9', '0']]],
];

/** On a touch screen, the same actions with the gestures and buttons that do them. */
const TOUCH_SECTIONS: readonly Section[] = [
  [
    'movement',
    [
      ['pan', 'drag'],
      ['zoom', 'pinch'],
      ['fitAll', 'menuButton'],
    ],
  ],
  [
    'building',
    [
      ['place', 'tap'],
      ['break', 'hold'],
      ['turn', 'tapSlotAgain'],
      ['label', 'labelButton', 'holdEmpty'],
    ],
  ],
  [
    'using',
    [
      ['lever', 'tap'],
      ['button', 'tap'],
      ['delay', 'tap'],
    ],
  ],
  [
    'game',
    [
      ['menu', 'menuButton'],
      ['save', 'menuButton'],
      ['undo', 'undoButton'],
      ['redo', 'redoButton'],
    ],
  ],
  [
    'selecting',
    [
      ['selectDrag', 'selectSlot'],
      ['moveArea', 'drag'],
      ['resizeArea', 'drag'],
      ['areaCommands', 'actionBar'],
      ['placeHeld', 'placeButton'],
      ['dropArea', 'tapOutside'],
      ['modules', 'modulesButton'],
      ['moduleName', 'modulesButton'],
      ['openTemplate', 'doubleTap'],
    ],
  ],
  ['hotbar', [['slot', 'tap']]],
];

/** Each gesture and button is shown with its picture: a finger's mark or the button's icon. */
const GESTURE_ICONS: Readonly<Record<string, IconName>> = {
  tap: 'tap',
  hold: 'hold',
  drag: 'drag',
  pinch: 'pinch',
  doubleTap: 'doubleTap',
  tapSlotAgain: 'rotate',
  holdEmpty: 'hold',
  labelButton: 'label',
  selectSlot: 'select',
  undoButton: 'undo',
  redoButton: 'redo',
  menuButton: 'menu',
  modulesButton: 'module',
  actionBar: 'copy',
  tapOutside: 'tap',
  placeButton: 'place',
};

const touch = touchUi.value;
const sections = touch ? TOUCH_SECTIONS : KEY_SECTIONS;
</script>

<template>
  <div class="controls" :class="{ touch }" role="dialog" :aria-label="t('game.controls.title')">
    <h1>{{ t('game.controls.title') }}</h1>
    <div ref="list" v-scroll-cue class="list blocky-scroll">
      <section v-for="[section, rows] in sections" :key="section">
        <h2>{{ t(`game.controls.sections.${section}`) }}</h2>
        <div v-for="[action, ...keys] in rows" :key="action" class="row">
          <span class="action">{{ t(`game.controls.actions.${action}`) }}</span>
          <span class="keys">
            <kbd v-for="key in keys" :key="key" class="blocky-key">
              <PixelIcon
                v-if="touch && GESTURE_ICONS[key]"
                class="gesture"
                :name="GESTURE_ICONS[key]"
              />
              {{ keyLabel(t, key) }}
            </kbd>
          </span>
        </div>
      </section>
    </div>
    <button ref="done" type="button" class="blocky-button done" autofocus @click="emit('done')">
      {{ t('game.controls.done') }}
    </button>
  </div>
</template>

<style scoped>
.controls {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: calc(18px + var(--safe-top)) var(--safe-right) calc(20px + var(--safe-bottom))
    var(--safe-left);
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  font: 28px var(--font-retro);
}

h1 {
  margin: 0 0 14px;
  font: 34px var(--font-pixel);
  text-shadow: 3px 3px #000;
}

.list {
  flex: 1;
  width: 100%;
  border-top: 2px solid #000;
  border-bottom: 2px solid #000;
  background: rgba(0, 0, 0, 0.35);
  box-shadow:
    inset 0 2px 0 #3a3a3a,
    inset 0 -2px 0 #3a3a3a;
}

section {
  width: min(700px, calc(100% - 32px));
  margin: 0 auto;
  padding: 6px 0 10px;
}

h2 {
  margin: 8px 0 6px;
  color: #fff;
  font: 28px var(--font-retro);
  text-align: center;
  text-shadow: 2px 2px #3f3f3f;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 16px;
  padding: 2px 0;
}

.action {
  color: #e0e0e0;
  text-shadow: 2px 2px #000;
}

.keys {
  display: flex;
  gap: 6px;
}

kbd:first-child {
  min-width: 150px;
}

/*
 * By touch: a solid backdrop (the corner buttons would show through), and each action with its
 * gestures stacked on the right, every one with its picture, in smaller caps that fit a phone.
 */
.controls.touch {
  background: #1d1e22;
  font-size: 24px;
}

.touch h1 {
  font-size: 28px;
}

.touch h2 {
  padding-bottom: 4px;
  border-bottom: 2px solid #3a3b42;
  font-size: 26px;
}

.touch section {
  width: min(620px, calc(100% - 28px));
}

.touch .row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
  padding: 5px 0;
  flex-wrap: nowrap;
}

.touch .row + .row {
  border-top: 1px solid #2c2d33;
}

.touch .keys {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.touch kbd,
.touch kbd:first-child {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 1px 10px 1px 8px;
  font-size: 20px;
  line-height: 24px;
  white-space: nowrap;
}

.gesture {
  flex: none;
  font-size: 16px;
  filter: drop-shadow(1px 1px 0 #333);
}

.done {
  width: min(480px, 80vw);
  margin-top: 16px;
  padding: 8px;
}

/*
 * On a low screen (a phone on its side) the title and Done share the top row, so the list has
 * the height to show more than a few rows.
 */
@media (max-height: 500px) and (orientation: landscape) {
  .controls {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) auto;
    align-items: center;
    padding-top: calc(8px + var(--safe-top));
    padding-bottom: 0;
  }

  h1,
  .touch h1 {
    margin: 0 0 8px 16px;
    font-size: 24px;
  }

  .done {
    grid-row: 1;
    grid-column: 2;
    width: auto;
    margin: 0 16px 8px 0;
    padding: 2px 24px;
  }

  .list {
    grid-column: 1 / -1;
    box-sizing: border-box;
    height: 100%;
    padding-bottom: var(--safe-bottom);
    border-bottom: none;
  }
}
</style>
