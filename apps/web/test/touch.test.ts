import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOLD_SHOWN_AFTER_MS,
  LONG_PRESS_MS,
  TouchInput,
  type TouchActions,
} from '../src/input/touch';
import { Camera } from '../src/renderer/camera';

/** A canvas stand-in: the input only listens to it and captures pointers on it. */
class FakeCanvas extends EventTarget {
  setPointerCapture(): void {}
}

interface Setup {
  readonly input: TouchInput;
  readonly canvas: FakeCanvas;
  readonly camera: Camera;
  readonly actions: { [K in keyof TouchActions]: ReturnType<typeof vi.fn> };
  /** Fingers, by number, and where they go (CSS px). */
  readonly down: (id: number, x: number, y: number, type?: string) => void;
  readonly move: (id: number, x: number, y: number) => void;
  readonly up: (id: number) => void;
}

/** A 400 × 400 view at 32 px a cell, so the cell under (200, 200) is (0, 0). */
interface State {
  readonly selecting?: boolean;
  readonly grabs?: boolean;
  readonly armed?: boolean;
  /** Whether a long press finds a block to break. */
  readonly block?: boolean;
  readonly label?: boolean;
}

function setup(state: State = {}): Setup {
  const canvas = new FakeCanvas();
  const camera = new Camera();
  camera.resize(400, 400);
  const actions = {
    tap: vi.fn(),
    openTemplateAt: vi.fn(() => true),
    breakAt: vi.fn(() => state.block ?? true),
    writeLabelAt: vi.fn(),
    labelArmed: vi.fn(() => state.label ?? false),
    selecting: vi.fn(() => state.selecting ?? false),
    selectArmed: vi.fn(() => state.armed ?? false),
    grabsArea: vi.fn(() => state.grabs ?? false),
    areaTap: vi.fn(),
    areaPress: vi.fn(),
    areaDrag: vi.fn(),
    areaRelease: vi.fn(),
    areaInterrupt: vi.fn(),
  };
  const input = new TouchInput(canvas as unknown as HTMLCanvasElement, camera, actions);
  input.attach();
  const send = (kind: string, id: number, x = 0, y = 0, type = 'touch'): void => {
    canvas.dispatchEvent(
      Object.assign(new Event(kind), { pointerId: id, pointerType: type, offsetX: x, offsetY: y }),
    );
  };
  return {
    input,
    canvas,
    camera,
    actions,
    down: (id, x, y, type) => send('pointerdown', id, x, y, type),
    move: (id, x, y) => send('pointermove', id, x, y),
    up: (id) => send('pointerup', id),
  };
}

describe('TouchInput', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('taps the cell under a finger lifted soon', () => {
    const { actions, down, up } = setup();
    down(1, 200 + 40, 200 + 5);
    up(1);
    expect(actions.tap).toHaveBeenCalledWith(1, 0);
  });

  it('drags the view with a finger that moves, without tapping', () => {
    const { actions, camera, down, move, up } = setup();
    down(1, 200, 200);
    move(1, 200 - 64, 200);
    up(1);
    expect(actions.tap).not.toHaveBeenCalled();
    // The world followed the finger two cells to the left.
    expect(camera.center[0]).toBeCloseTo(2.5);
  });

  it('shows a hold only after a moment, and never once the finger drags the view', () => {
    const { input, down, move } = setup();
    down(1, 210, 220);
    vi.advanceTimersByTime(HOLD_SHOWN_AFTER_MS - 1);
    expect(input.hold()).toBeUndefined();
    vi.advanceTimersByTime(2);
    expect(input.hold()).toMatchObject({ sx: 210, sy: 220, progress: expect.any(Number) });
    move(1, 260, 220);
    expect(input.hold()).toBeUndefined();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(input.hold()).toBeUndefined();
  });

  it('breaks the block under a finger held still, and the lift does nothing more', () => {
    const { actions, down, up } = setup();
    down(1, 210, 220);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(actions.breakAt).toHaveBeenCalledWith(210, 220);
    up(1);
    expect(actions.tap).not.toHaveBeenCalled();
    expect(actions.writeLabelAt).not.toHaveBeenCalled();
  });

  it('writes a label where a long press finds no block, once the finger lifts', () => {
    const { actions, down, up } = setup({ block: false });
    down(1, 210, 220);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(actions.writeLabelAt).not.toHaveBeenCalled();
    up(1);
    expect(actions.writeLabelAt).toHaveBeenCalledWith(210, 220);
  });

  it('writes a label with a tap while the label tool is on', () => {
    const { actions, down, up } = setup({ label: true });
    down(1, 210, 220);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    up(1);
    expect(actions.breakAt).not.toHaveBeenCalled();
    expect(actions.writeLabelAt).toHaveBeenCalledWith(210, 220);
    expect(actions.tap).not.toHaveBeenCalled();
  });

  it('zooms with two fingers spreading apart, without tapping or long-pressing', () => {
    const { actions, camera, down, move, up } = setup();
    const before = camera.cellSize;
    down(1, 180, 200);
    down(2, 220, 200);
    move(1, 160, 200);
    move(2, 240, 200);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    up(1);
    up(2);
    expect(camera.cellSize).toBeCloseTo(before * 2);
    expect(actions.tap).not.toHaveBeenCalled();
    expect(actions.breakAt).not.toHaveBeenCalled();
  });

  it('opens the template on a double tap', () => {
    const { actions, down, up } = setup();
    down(1, 200, 200);
    up(1);
    down(1, 202, 201);
    up(1);
    expect(actions.tap).toHaveBeenCalledTimes(1);
    expect(actions.openTemplateAt).toHaveBeenCalledWith(0, 0);
  });

  it('works on areas where a press grabs them', () => {
    const { actions, down, move, up } = setup({ selecting: true, grabs: true, armed: true });
    down(1, 200, 200);
    move(1, 264, 200);
    up(1);
    expect(actions.areaPress).toHaveBeenCalledWith(0.5, 0.5, true);
    expect(actions.areaDrag).toHaveBeenLastCalledWith(2.5, 0.5);
    expect(actions.areaRelease).toHaveBeenCalledOnce();
  });

  it('taps on areas outside the selection, and holding there does nothing', () => {
    const { actions, down, up } = setup({ selecting: true });
    down(1, 200, 200);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    up(1);
    expect(actions.breakAt).not.toHaveBeenCalled();
    expect(actions.areaTap).toHaveBeenCalledWith(0.5, 0.5);
  });

  it('breaks off an area drag when a second finger comes down', () => {
    const { actions, down, up } = setup({ selecting: true, grabs: true });
    down(1, 200, 200);
    down(2, 240, 200);
    up(1);
    up(2);
    expect(actions.areaInterrupt).toHaveBeenCalledOnce();
    expect(actions.areaRelease).not.toHaveBeenCalled();
  });

  it('leaves the mouse alone', () => {
    const { actions, down, up } = setup();
    down(1, 200, 200, 'mouse');
    up(1);
    expect(actions.tap).not.toHaveBeenCalled();
  });
});
