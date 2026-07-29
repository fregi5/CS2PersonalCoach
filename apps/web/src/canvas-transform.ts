export interface ContainTransform { scale: number; offsetX: number; offsetY: number; width: number; height: number }
export function calculateContainTransform(canvasWidth: number, canvasHeight: number, contentWidth: number, contentHeight: number): ContainTransform {
  if ([canvasWidth, canvasHeight, contentWidth, contentHeight].some(value => !Number.isFinite(value) || value <= 0)) throw new Error("canvas and radar dimensions must be positive");
  const scale = Math.min(canvasWidth / contentWidth, canvasHeight / contentHeight), width = contentWidth * scale, height = contentHeight * scale;
  return { scale, width, height, offsetX: (canvasWidth - width) / 2, offsetY: (canvasHeight - height) / 2 };
}
export function radarToCanvas(x: number, y: number, transform: ContainTransform) { return { x: transform.offsetX + x * transform.scale, y: transform.offsetY + y * transform.scale }; }
export function canvasToRadar(x: number, y: number, transform: ContainTransform, radarWidth: number, radarHeight: number) {
  if (![x, y, radarWidth, radarHeight].every(Number.isFinite) || radarWidth <= 0 || radarHeight <= 0) throw new Error("canvas point and radar dimensions must be finite");
  const normalizedX = (x - transform.offsetX) / transform.width;
  const normalizedY = (y - transform.offsetY) / transform.height;
  return {
    x: normalizedX * radarWidth,
    y: normalizedY * radarHeight,
    outOfBounds: normalizedX < 0 || normalizedY < 0 || normalizedX > 1 || normalizedY > 1,
  };
}

// CS world yaw uses +Y as the positive 90-degree direction. Radar conversion
// flips world Y into image Y, so its 2D direction must be mirrored as well.
// Pitch is intentionally not folded into a top-down arrow.
export function worldYawToCanvasRadians(yawDegrees: number): number { return -yawDegrees * Math.PI / 180; }
