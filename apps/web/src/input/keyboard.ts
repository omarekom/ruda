import { slotForKey } from '../game/hotbar';

const PAN_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/** How much one press of a zoom key zooms in (or, inverted, out). */
const ZOOM_STEP = 1.25;

/** Whether the key is a plus (1) or minus (-1) key; digit keys stay hotbar slots whatever they type. */
function zoomDirection(event: KeyboardEvent): number {
  if (event.code === 'NumpadAdd' || event.code === 'Equal') return 1;
  if (event.code === 'NumpadSubtract' || event.code === 'Minus') return -1;
  if (event.code.startsWith('Digit')) return 0;
  return event.key === '+' ? 1 : event.key === '-' ? -1 : 0;
}

/** What the game does for keys that stand in for the mouse or act on the view. */
export interface KeyboardActions {
  readonly zoomBy: (factor: number) => void;
  /** Space, like a click of the left mouse button. */
  readonly primary: () => void;
  /** Delete, like a click of the right mouse button. */
  readonly secondary: () => void;
  /** T: writes or edits the label at the cursor. */
  readonly editLabel: () => void;
  /** 1–9 and 0: a hotbar slot, by its index. */
  readonly slot: (index: number) => void;
  /** R: turns the held block, or else the selection or what is in hand. */
  readonly rotate: () => void;
  /** M: makes the selection a module. */
  readonly makeModule: () => void;
  /** Q: the left button selects, as with Shift held, until a selection is started. */
  readonly toggleSelect: () => void;
  /** Shift+F: zooms to show everything in the world. */
  readonly fitAll: () => void;
  /** Ctrl+C, Ctrl+X, Ctrl+V. */
  readonly clipboard: (action: 'copy' | 'cut' | 'paste') => void;
}

const CLIPBOARD_KEYS: Readonly<Record<string, 'copy' | 'cut' | 'paste'>> = {
  KeyC: 'copy',
  KeyX: 'cut',
  KeyV: 'paste',
};

const SHIFT_KEYS = new Set(['ShiftLeft', 'ShiftRight']);

/**
 * Tracks held pan keys and Shift, and handles hotbar shortcuts (0–9, R), the zoom keys (+, −),
 * the mouse button aliases (Space, Delete), the label key (T), Make module (M), the select
 * cursor (Q), zoom to fit (Shift+F) and the clipboard keys (Ctrl+C, Ctrl+X, Ctrl+V).
 */
export class KeyboardInput {
  private readonly pressed = new Set<string>();
  private readonly shifts = new Set<string>();

  constructor(private readonly actions: KeyboardActions) {}

  attach(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.pressed.clear();
    this.shifts.clear();
  }

  /** Whether Shift is held, which makes the left button select. */
  get shiftHeld(): boolean {
    return this.shifts.size > 0;
  }

  /** Sum of held pan directions, each component in [-1, 1]. */
  panDirection(): [number, number] {
    let x = 0;
    let y = 0;
    for (const code of this.pressed) {
      const [dx, dy] = PAN_KEYS[code] ?? [0, 0];
      x += dx;
      y += dy;
    }
    return [Math.sign(x), Math.sign(y)];
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (SHIFT_KEYS.has(event.code)) this.shifts.add(event.code);
    const clipboard = CLIPBOARD_KEYS[event.code];
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && clipboard) {
      event.preventDefault();
      if (!event.repeat) this.actions.clipboard(clipboard);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space') {
      // Also keeps Space from pressing a focused button, such as the last hotbar slot clicked.
      event.preventDefault();
      if (!event.repeat) this.actions.primary();
      return;
    }
    if (event.code === 'Delete') {
      if (!event.repeat) this.actions.secondary();
      return;
    }
    if (event.code === 'KeyT') {
      // The label editor takes the focus now, and the T itself must not be typed into it.
      event.preventDefault();
      if (!event.repeat) this.actions.editLabel();
      return;
    }
    if (event.code in PAN_KEYS) {
      this.pressed.add(event.code);
      event.preventDefault();
      return;
    }
    const zoom = zoomDirection(event);
    if (zoom !== 0) {
      this.actions.zoomBy(ZOOM_STEP ** zoom);
      event.preventDefault();
      return;
    }
    const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
    if (digit) {
      // A command may open the label editor at once, and the digit must not be typed into it.
      event.preventDefault();
      if (!event.repeat) this.actions.slot(slotForKey(Number(digit)));
    } else if (event.code === 'KeyR' && !event.repeat) {
      this.actions.rotate();
    } else if (event.code === 'KeyM' && !event.shiftKey && !event.repeat) {
      // Make module opens the name editor at once, and the M must not be typed into it.
      event.preventDefault();
      this.actions.makeModule();
    } else if (event.code === 'KeyQ' && !event.shiftKey && !event.repeat) {
      this.actions.toggleSelect();
    } else if (event.code === 'KeyF' && event.shiftKey && !event.repeat) {
      this.actions.fitAll();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
    this.shifts.delete(event.code);
    if (event.code === 'Space') {
      // A focused button would be pressed by Space on its release.
      event.preventDefault();
    }
  };

  private readonly onBlur = (): void => {
    this.pressed.clear();
    this.shifts.clear();
  };
}
