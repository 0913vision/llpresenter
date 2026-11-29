import type {SlideBackground} from '@core/schema/screens/theme';
import type {GradientBackground} from '@core/theme';
import {cssGradientAngle} from './gradientAngle';

const NOISE_SIZE = 64;
const NEUTRAL_CHANNEL_SPREAD = 2;
const MIN_HUE_CHROMA = 0.0001;
const NOISE_SOURCE = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${NOISE_SIZE}" height="${NOISE_SIZE}"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="1" seed="7"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity=".003"/></svg>`)}`;
const NOISE = `url("${NOISE_SOURCE}")`;

// NOTE(0913vision): The grain texture loads once as the app starts, so the
// first gradient drawn shows in its first frame instead of a frame of its
// plain color.
/** The grain texture laid over gradients. */
export const loadedNoise =
  typeof Image === 'undefined'
    ? undefined
    : Object.assign(new Image(), {src: NOISE_SOURCE});

function gradientColor(color: string): string {
  const channels = [1, 3, 5].map(offset =>
    parseInt(color.slice(offset, offset + 2), 16),
  );
  // NOTE(0913vision): A tiny chroma floor keeps exact grays on the same
  // native missing-hue path as near grays instead of spinning their hue.
  return Math.max(...channels) - Math.min(...channels) <= NEUTRAL_CHANNEL_SPREAD
    ? `oklch(from ${color} l max(c, ${MIN_HUE_CHROMA}) none)`
    : color;
}

/** Samples the same shorter-hue interpolation as the output, including hard edges. */
export function themeGradientColorAt(
  gradient: GradientBackground,
  position: number,
): string {
  let left = gradient.stops[0];
  if (left === undefined) return '#000000';
  if (position < left.position) return left.color;
  for (const right of gradient.stops.slice(1)) {
    if (position < right.position) {
      const amount =
        (position - left.position) / (right.position - left.position);
      return `color-mix(in oklch shorter hue, ${gradientColor(left.color)} ${(1 - amount) * 100}%, ${gradientColor(right.color)} ${amount * 100}%)`;
    }
    left = right;
  }
  return left.color;
}

/** The opaque base under a background; a picture has none. */
export function backgroundColorOf(
  background: SlideBackground | undefined,
): string | undefined {
  if (background?.kind === 'color') return background.color;
  return background?.kind === 'gradient'
    ? background.stops[0]?.color
    : undefined;
}

/** How a color or gradient is painted, with the PowerPoint clockwise angle. */
export function backgroundPaint(background: SlideBackground | undefined) {
  const color = backgroundColorOf(background);
  if (background?.kind !== 'gradient') {
    return {
      backgroundColor: color ?? 'transparent',
      backgroundImage: 'none',
      backgroundSize: 'auto',
      backgroundRepeat: 'no-repeat',
    };
  }
  const stops = background.stops
    .map(stop => `${gradientColor(stop.color)} ${stop.position}%`)
    .join(', ');
  return {
    backgroundColor: color ?? 'transparent',
    backgroundImage: `${NOISE}, linear-gradient(${cssGradientAngle(background.angle)}deg in oklch shorter hue, ${stops})`,
    backgroundSize: `${NOISE_SIZE}px ${NOISE_SIZE}px, 100% 100%`,
    backgroundRepeat: 'repeat, no-repeat',
  };
}
