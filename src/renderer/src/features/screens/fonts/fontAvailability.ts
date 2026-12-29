import {
  installedFamily,
  isBundledFont,
  missingFonts,
} from '@renderer/platform/screens/missingFonts';
import type {SelectOption} from '@renderer/ui/choices/SelectMenu';
import {menuAvailability} from '@renderer/ui/menus/menuModel';
import type {FontCatalogState} from './useFontCatalog';

const BUNDLED_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const BUNDLED_WEIGHT_MIN = 45;
const BUNDLED_WEIGHT_MAX = 920;
export function missingFontReason(
  font: string | readonly string[],
  state: FontCatalogState,
): string | undefined {
  if (state.status !== 'ready') return undefined;
  const missing = missingFonts(typeof font === 'string' ? [font] : font, state);
  return missing.length
    ? `글꼴이 없어 Pretendard로 표시 중: ${missing.join(', ')}`
    : undefined;
}

/** Keeps unsupported saved weights visible while offering the family's real weights. */
export function weightChoices(
  font: string,
  weight: number,
  state: FontCatalogState,
): ReadonlyArray<SelectOption<string>> {
  if (state.status !== 'ready' && !isBundledFont(font)) {
    return [
      {
        value: String(weight),
        label: String(weight),
        busyLabel:
          state.status === 'loading' ? '설치 글꼴을 불러오는 중' : undefined,
        disabled: true,
        title:
          state.status === 'loading'
            ? '설치 글꼴을 불러오는 중'
            : '설치 글꼴을 불러올 수 없습니다.',
      },
    ];
  }
  const family =
    state.status === 'ready' && !isBundledFont(font)
      ? installedFamily(font, state.families)
      : undefined;
  const weights = family?.weights ?? BUNDLED_WEIGHTS;
  const supported =
    weights.includes(weight) ||
    (family === undefined &&
      weight >= BUNDLED_WEIGHT_MIN &&
      weight <= BUNDLED_WEIGHT_MAX);
  return [...new Set([...weights, weight])]
    .sort((left, right) => left - right)
    .map(value => ({
      value: String(value),
      label: String(value),
      ...menuAvailability(
        value === weight && !supported ? '이 글꼴에 없는 굵기' : undefined,
      ),
    }));
}
