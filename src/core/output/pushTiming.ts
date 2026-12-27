import {easePush} from './pushEasing.mjs';

export const PUSH_CURVE = [0.46, 0, 0.56, 1] as const;
export const PUSH_EASING = `cubic-bezier(${PUSH_CURVE.join(', ')})`;

export function pushPosition(progress: number): number {
  return easePush(progress, PUSH_CURVE);
}
