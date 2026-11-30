import { describe, expect, it } from 'vitest';
import { Camera, MAX_CELL_SIZE } from '../src/renderer/camera';

function camera(): Camera {
  const result = new Camera();
  result.resize(800, 600);
  return result;
}

describe('Camera', () => {
  it('round-trips screen and world coordinates', () => {
    const cam = camera();
    cam.panBy(123, -45);
    const [wx, wy] = cam.screenToWorld(10, 20);
    expect(cam.worldToScreen(wx, wy)).toEqual([10, 20]);
  });

  it('keeps the point under the cursor fixed while zooming', () => {
    const cam = camera();
    const before = cam.screenToWorld(100, 500);
    cam.zoomAt(100, 500, 1.7);
    const after = cam.screenToWorld(100, 500);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it('clamps the zoom level', () => {
    const cam = camera();
    cam.zoomAt(0, 0, 1000);
    expect(cam.cellSize).toBe(MAX_CELL_SIZE);
  });

  it('reports the visible cells', () => {
    const rect = camera().visibleCells();
    expect(rect.maxX - rect.minX + 1).toBeGreaterThanOrEqual(800 / 32);
    expect(rect.maxY - rect.minY + 1).toBeGreaterThanOrEqual(600 / 32);
  });

  it('reveals an area by zooming out only as far as needed, never in', () => {
    const camera = new Camera();
    camera.resize(1000, 600);
    camera.setCellSize(32);
    const inset = { top: 50, right: 50, bottom: 50, left: 50 };
    camera.reveal({ x: 0, y: 0, width: 100, height: 10 }, inset);
    expect(camera.cellSize).toBe(9);
    expect(camera.center).toEqual([50, 5]);
    camera.reveal({ x: 0, y: 0, width: 2, height: 2 }, inset);
    expect(camera.cellSize).toBe(9);
  });

  it('reveals an area above what covers the bottom of the view', () => {
    const camera = new Camera();
    camera.resize(1000, 600);
    camera.setCellSize(10);
    camera.reveal(
      { x: 0, y: 0, width: 10, height: 10 },
      { top: 0, right: 0, bottom: 200, left: 0 },
    );
    // The free part is the top 400 px; the area's middle (5, 5) is at its middle, 200 px down.
    expect(camera.worldToScreen(5, 5)).toEqual([500, 200]);
  });
});
