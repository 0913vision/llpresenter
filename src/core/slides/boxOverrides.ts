import {sameJson} from '@core/common/sameJson';
import type {Screen} from '@core/schema/screens/screens';
import {
  THEME_FILE_LIMITS,
  type OwnThemeScreen,
  type ThemeFile,
  type ThemeTextElement,
} from '@core/schema/screens/theme';
import type {Slide, SlideBoxOverride} from '@core/schema/slides/slide';
import {resolveThemeScreen} from '@core/theme';
import {boxOfTextElement} from './boxes';

export const BOLD_BOX_WEIGHT = 700;
const REGULAR_BOX_WEIGHT = 400;

/** The slide's saved changes for one named box, if it has any. */
export function boxOverrideOf(
  slide: Pick<Slide, 'boxOverrides'>,
  name: string,
) {
  const overrides = slide.boxOverrides;
  return overrides !== undefined && Object.hasOwn(overrides, name)
    ? overrides[name]
    : undefined;
}

/** Whether the slide can edit this box within the saved entry limit. */
export function canAddBoxOverride(slide: Slide, name: string): boolean {
  return (
    boxOverrideOf(slide, name) !== undefined ||
    Object.keys(slide.boxOverrides ?? {}).length < THEME_FILE_LIMITS.boxes
  );
}

/** Patches one box's saved properties on the slide. */
export function withBoxOverride(
  slide: Slide,
  name: string,
  change: SlideBoxOverride,
): Slide {
  if (!canAddBoxOverride(slide, name)) return slide;
  const before = boxOverrideOf(slide, name);
  const entry = {...before, ...change};
  return sameJson(before, entry)
    ? slide
    : {...slide, boxOverrides: {...slide.boxOverrides, [name]: entry}};
}

/** Returns one box to its theme's properties. */
export function resetBoxOverride(slide: Slide, name: string): Slide {
  const {boxOverrides, ...rest} = slide;
  if (boxOverrides === undefined || !Object.hasOwn(boxOverrides, name)) {
    return slide;
  }
  const {[name]: _removed, ...kept} = boxOverrides;
  return Object.keys(kept).length === 0 ? rest : {...rest, boxOverrides: kept};
}

function mergeBox(
  element: ThemeTextElement,
  {frame, bold, color, size, align}: SlideBoxOverride,
): ThemeTextElement {
  const ownFit =
    element.fit !== undefined &&
    (frame !== undefined || size !== undefined || bold !== undefined);
  return {
    ...element,
    frame: frame ?? element.frame,
    style: {
      ...element.style,
      weight:
        bold === undefined
          ? element.style.weight
          : bold
            ? BOLD_BOX_WEIGHT
            : REGULAR_BOX_WEIGHT,
      color: color ?? element.style.color,
      size: size ?? element.style.size,
      align: align ?? element.style.align,
    },
    ...(ownFit
      ? {
          fit: {
            ...element.fit,
            together: false,
            ...(size === undefined ? {} : {sizes: [size]}),
          },
        }
      : {}),
    ...(color === undefined || element.empty === undefined
      ? {}
      : {empty: {...element.empty, color}}),
  };
}

/** Resolves a theme screen and applies the slide's audience box edits. */
export function slideScreenOf(
  theme: ThemeFile,
  screen: Pick<Screen, 'id' | 'kind'>,
  boxOverrides: Slide['boxOverrides'],
): OwnThemeScreen | null {
  const resolved = resolveThemeScreen(theme, screen);
  if (resolved === null) return null;
  const {layout, usesAudience} = resolved;
  if (!usesAudience || boxOverrides === undefined) return layout;
  const detached = new Set<string>();
  const elements = layout.elements.map(element => {
    if (element.kind !== 'text') return element;
    const name = boxOfTextElement(theme, element);
    const entry =
      name === undefined ? undefined : boxOverrideOf({boxOverrides}, name);
    if (entry === undefined) return element;
    if (entry.frame !== undefined) detached.add(element.id);
    return mergeBox(element, entry);
  });
  if (detached.size === 0) return {...layout, elements};
  const stacks = layout.stacks?.flatMap(stack => {
    const texts = stack.texts.filter(id => !detached.has(id));
    return texts.length === 0 ? [] : [{...stack, texts}];
  });
  const splits = layout.splits?.flatMap(split => {
    const upper = split.upper.filter(id => !detached.has(id));
    return upper.length === 0 ? [] : [{...split, upper}];
  });
  return {
    ...layout,
    elements,
    ...(stacks === undefined ? {} : {stacks}),
    ...(splits === undefined ? {} : {splits}),
  };
}
