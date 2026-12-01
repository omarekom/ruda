import { describe, expect, it } from 'vitest';
import { noticeShownMs } from '../src/game/notice';

describe('noticeShownMs', () => {
  it('shows a short notice for the usual moment', () => {
    expect(noticeShownMs('Undo')).toBe(1400);
  });

  it('keeps a longer message up long enough to read it', () => {
    const long = "A module's top left cell holds its name, so no copy can lie there";
    expect(noticeShownMs(long)).toBeGreaterThan(4000);
    expect(noticeShownMs(long)).toBeGreaterThan(noticeShownMs('World saved'));
  });

  it('never stays up for ages', () => {
    expect(noticeShownMs('x'.repeat(1000))).toBe(8000);
  });
});
