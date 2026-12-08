import type {FontCatalog, FontFamily} from '@core/schema/screens/fontCatalog';
import type {SelectOption} from '@renderer/ui/choices/SelectMenu';
import {menuAvailability} from '@renderer/ui/menus/menuModel';
import type {FontCatalogState} from './useFontCatalog';

const BUNDLED_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const BUNDLED_WEIGHT_MIN = 45;
const BUNDLED_WEIGHT_MAX = 920;
const BUNDLED_NAMES = ['pretendard', 'pretendard variable'];
/** Normalizes family names for comparison without changing saved values. */
export function normalizeFontName(name: string): string {
  return name.trim().normalize('NFC').toLowerCase();
}

/** Identifies the bundled family by either supported name. */
export function isBundledFont(name: string): boolean {
  return BUNDLED_NAMES.includes(normalizeFontName(name));
}

function namesOf(family: FontFamily): readonly string[] {
  return [family.family, family.label, ...family.aliases].map(
    normalizeFontName,
  );
}

/** Matches localized names and aliases without rewriting the saved family. */
export function installedFamily(
  font: string,
  families: FontCatalog,
): FontFamily | undefined {
  return families.find(family =>
    namesOf(family).includes(normalizeFontName(font)),
  );
}

/** Shows a fallback warning only after successful native enumeration. */
export function missingFontReason(
  font: string,
  state: FontCatalogState,
): string | undefined {
  if (
    state.status !== 'ready' ||
    !state.verified ||
    isBundledFont(font) ||
    installedFamily(font, state.families) !== undefined
  ) {
    return undefined;
  }
  return `글꼴이 없어 Pretendard로 표시 중: ${font}`;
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
            : '설치 글꼴을 불러오지 못했습니다.',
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
