import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyboardInput, type KeyboardActions } from '../src/input/keyboard';

/** A key press as the browser reports it, with only what the input reads. */
function press(code: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}): Event {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    code,
    key: code.replace(/^Key|^Digit/, '').toLowerCase(),
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...modifiers,
  });
  window.dispatchEvent(event);
  return event;
}

describe('KeyboardInput', () => {
  let calls: string[];
  let input: KeyboardInput;

  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    calls = [];
    const actions: KeyboardActions = {
      zoomBy: (factor) => calls.push(`zoom ${factor > 1 ? 'in' : 'out'}`),
      primary: () => calls.push('primary'),
      secondary: () => calls.push('secondary'),
      editLabel: () => calls.push('label'),
      slot: (index) => calls.push(`slot ${index}`),
      rotate: () => calls.push('rotate'),
      makeModule: () => calls.push('module'),
      toggleSelect: () => calls.push('select'),
      fitAll: () => calls.push('fit'),
      clipboard: (action) => calls.push(action),
    };
    input = new KeyboardInput(actions);
    input.attach();
  });

  afterEach(() => {
    input.detach();
    vi.unstubAllGlobals();
  });

  it('runs the clipboard keys and keeps them from the browser', () => {
    expect(press('KeyC', { ctrlKey: true }).defaultPrevented).toBe(true);
    press('KeyX', { ctrlKey: true });
    press('KeyV', { ctrlKey: true });
    expect(calls).toEqual(['copy', 'cut', 'paste']);
  });

  it('leaves Ctrl+Shift+C and other Ctrl keys to the browser', () => {
    expect(press('KeyC', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    press('KeyR', { ctrlKey: true });
    expect(calls).toEqual([]);
  });

  it('makes a module with M, turns with R and picks slots with digits', () => {
    // M opens the name editor, so it must not be typed into it.
    expect(press('KeyM').defaultPrevented).toBe(true);
    press('KeyR');
    press('Digit1');
    expect(press('Digit0').defaultPrevented).toBe(true);
    expect(calls).toEqual(['module', 'rotate', 'slot 0', 'slot 9']);
  });

  it('turns the select cursor on with Q and fits the world with Shift+F, not plain F', () => {
    press('KeyQ');
    press('KeyF');
    press('KeyF', { shiftKey: true });
    expect(calls).toEqual(['select', 'fit']);
  });

  it('knows whether Shift is held', () => {
    press('ShiftLeft', { shiftKey: true });
    expect(input.shiftHeld).toBe(true);
    window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'ShiftLeft' }));
    expect(input.shiftHeld).toBe(false);
  });

  it('stands in for the mouse with Space and Delete', () => {
    press('Space');
    press('Delete');
    press('KeyT');
    expect(calls).toEqual(['primary', 'secondary', 'label']);
  });
});
