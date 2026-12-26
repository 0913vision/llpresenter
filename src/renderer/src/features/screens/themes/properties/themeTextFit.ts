import {textSizes} from '@core/theme';
import {
  THEME_FILE_LIMITS,
  type ThemeGroupedText,
} from '@core/schema/screens/theme';

/** The 긴 글 settings of a text of a theme. */
export type TextFit = NonNullable<ThemeGroupedText['fit']>;

/** A change of the 긴 글 settings; undefined or false takes a setting away. */
export type TextFitUpdate = {
  readonly [Key in keyof TextFit]?: TextFit[Key] | false | undefined;
};

/**
 * The size steps typed in 크기 단계: the numbers between commas, each once,
 * largest first, since the first step that fits is drawn; only font sizes, and
 * at most {@link THEME_FILE_LIMITS.sizeSteps}. None when nothing is typed.
 */
function typedSizes(text: string): number[] {
  return [...new Set(text.split(',').map(part => Number(part.trim())))].filter(
    Number.isFinite,
  );
}

/** Rejects the whole entry even when only one step is too large. */
export function stepProblem(text: string, size: number): string | undefined {
  return typedSizes(text).some(step => step >= size)
    ? '크기보다 작은 값을 입력하십시오.'
    : undefined;
}

export function sizeSteps(text: string, size: number): number[] | undefined {
  const {min, max} = THEME_FILE_LIMITS.fontSize;
  const valid = typedSizes(text).filter(step => step >= min && step <= max);
  const sizes = textSizes(size, valid).slice(
    1,
    THEME_FILE_LIMITS.sizeSteps + 1,
  );
  return sizes.length === 0 ? undefined : sizes;
}

/**
 * The 긴 글 settings after `update`. A setting that is off is left out, and a
 * text with none of them has no settings at all.
 */
export function fitAfter(
  fit: TextFit | undefined,
  update: TextFitUpdate,
): TextFit | undefined {
  const next: TextFit = Object.fromEntries(
    Object.entries({...fit, ...update}).filter(
      ([, value]) => value !== undefined && value !== false,
    ),
  );
  return Object.keys(next).length === 0 ? undefined : next;
}

export function resizeText(
  element: ThemeGroupedText,
  size: number,
): ThemeGroupedText {
  const {fit, ...rest} = element;
  const steps = textSizes(element.style.size, fit?.sizes).slice(1);
  const smaller = textSizes(size, steps).slice(1);
  const next = fitAfter(fit, {sizes: smaller.length ? smaller : undefined});
  const resized = {...rest, style: {...element.style, size}};
  return next === undefined ? resized : {...resized, fit: next};
}
