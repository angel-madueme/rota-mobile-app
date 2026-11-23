/**
 * ROTA — fitScale Unit Tests
 *
 * Verifies uniform aspect-ratio scaling for illustration stage artboards:
 * - exact fit (1:1 aspect match)
 * - wide stage (constrained by height)
 * - tall stage (constrained by width)
 * - tiny stage (clamped to minScale)
 * - huge stage (clamped to maxScale)
 * - zero/negative edge cases (fallback to 1.0)
 */

import {
  fitScale,
  DEFAULT_ARTBOARD_WIDTH,
  DEFAULT_ARTBOARD_HEIGHT,
  DEFAULT_MIN_SCALE,
  DEFAULT_MAX_SCALE,
} from '../src/lib/fitScale';

describe('fitScale pure utility', () => {
  const artboardW = DEFAULT_ARTBOARD_WIDTH; // 328
  const artboardH = DEFAULT_ARTBOARD_HEIGHT; // 400

  it('returns 1.0 for exact fit matching artboard dimensions', () => {
    const scale = fitScale(artboardW, artboardH);
    expect(scale).toBeCloseTo(1.0, 5);
  });

  it('handles wide stage constrained by height', () => {
    // Stage is 600 wide but only 400 high; scale is constrained by 400 / 400 = 1.0
    const scale = fitScale(600, 400);
    expect(scale).toBeCloseTo(1.0, 5);

    // Stage is 600 wide and 320 high; scale is 320 / 400 = 0.8
    const scale2 = fitScale(600, 320);
    expect(scale2).toBeCloseTo(0.8, 5);
  });

  it('handles tall stage constrained by width', () => {
    // Stage is 328 wide and 800 high; scale is constrained by 328 / 328 = 1.0
    const scale = fitScale(328, 800);
    expect(scale).toBeCloseTo(1.0, 5);

    // Stage is 262.4 wide and 800 high; scale is 262.4 / 328 = 0.8
    const scale2 = fitScale(262.4, 800);
    expect(scale2).toBeCloseTo(0.8, 5);
  });

  it('clamps tiny stage to minScale (0.6)', () => {
    // Stage is 100 x 100 (scale would be 100/400 = 0.25, clamped to 0.6)
    const scale = fitScale(100, 100);
    expect(scale).toBe(DEFAULT_MIN_SCALE);
    expect(scale).toBe(0.6);
  });

  it('clamps huge stage to maxScale (1.15)', () => {
    // Stage is 1000 x 1000 (scale would be 1000/400 = 2.5, clamped to 1.15)
    const scale = fitScale(1000, 1000);
    expect(scale).toBe(DEFAULT_MAX_SCALE);
    expect(scale).toBe(1.15);
  });

  it('safely handles zero or negative dimensions by returning 1.0', () => {
    expect(fitScale(0, 400)).toBe(1);
    expect(fitScale(328, 0)).toBe(1);
    expect(fitScale(-100, 400)).toBe(1);
    expect(fitScale(328, -50)).toBe(1);
    expect(fitScale(328, 400, 0, 400)).toBe(1);
    expect(fitScale(328, 400, 328, 0)).toBe(1);
  });

  it('respects custom minScale and maxScale bounds', () => {
    expect(fitScale(100, 100, 328, 400, 0.4, 1.5)).toBe(0.4);
    expect(fitScale(1000, 1000, 328, 400, 0.4, 1.5)).toBe(1.5);
  });
});
