export interface ContainTransform { scale: number; offsetX: number; offsetY: number; width: number; height: number }
export function calculateContainTransform(canvasWidth: number, canvasHeight: number, contentWidth: number, contentHeight: number): ContainTransform {
  if ([canvasWidth, canvasHeight, contentWidth, contentHeight].some(value => !Number.isFinite(value) || value <= 0)) throw new Error("canvas and radar dimensions must be positive");
  const scale = Math.min(canvasWidth / contentWidth, canvasHeight / contentHeight), width = contentWidth * scale, height = contentHeight * scale;
  return { scale, width, height, offsetX: (canvasWidth - width) / 2, offsetY: (canvasHeight - height) / 2 };
}
export function radarToCanvas(x: number, y: number, transform: ContainTransform) { return { x: transform.offsetX + x * transform.scale, y: transform.offsetY + y * transform.scale }; }
