/** Inverts the time coordinate of a cubic Bézier before reading its position. */
export function easePush(progress, curve) {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const t = (low + high) / 2;
    const u = 1 - t;
    const x = 3 * u * t * (u * curve[0] + t * curve[2]) + t * t * t;
    if (x < progress) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  const u = 1 - t;
  return 3 * u * t * (u * curve[1] + t * curve[3]) + t * t * t;
}
