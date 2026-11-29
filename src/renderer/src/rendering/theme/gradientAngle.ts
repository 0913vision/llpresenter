/**
 * The CSS angle of a theme gradient's angle. A theme gives PowerPoint's angle,
 * where 0 runs left to right; CSS starts at the bottom and runs to the top.
 */
export function cssGradientAngle(angle: number): number {
  return (angle + 90) % 360;
}
