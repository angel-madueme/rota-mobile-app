/**
 * ROTA — Illustration Stage Scale Utility
 *
 * Uniformly scales a fixed reference artboard (e.g. 328 x 400 dp) to fit
 * within the measured stage dimensions on the device.
 * Clamps the scale to [minScale, maxScale] (default 0.6 to 1.15) to maintain
 * readability and prevent extreme shrinking or oversized clipping.
 *
 * Aspect ratio is strictly preserved (never stretches).
 */

export const DEFAULT_ARTBOARD_WIDTH = 328;
export const DEFAULT_ARTBOARD_HEIGHT = 400;
export const DEFAULT_MIN_SCALE = 0.6;
export const DEFAULT_MAX_SCALE = 1.15;

export function fitScale(
  stageWidth: number,
  stageHeight: number,
  artboardWidth: number = DEFAULT_ARTBOARD_WIDTH,
  artboardHeight: number = DEFAULT_ARTBOARD_HEIGHT,
  minScale: number = DEFAULT_MIN_SCALE,
  maxScale: number = DEFAULT_MAX_SCALE
): number {
  if (
    stageWidth <= 0 ||
    stageHeight <= 0 ||
    artboardWidth <= 0 ||
    artboardHeight <= 0
  ) {
    return 1;
  }

  const scaleX = stageWidth / artboardWidth;
  const scaleY = stageHeight / artboardHeight;
  const uniformScale = Math.min(scaleX, scaleY);

  return Math.min(Math.max(uniformScale, minScale), maxScale);
}
