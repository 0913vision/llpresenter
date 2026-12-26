import {sameJson} from '@core/common/sameJson';
import type {Screen} from '@core/schema/screens/screens';
import {
  THEME_FILE_LIMITS,
  type OwnThemeScreen,
  type ThemeFile,
  type ThemeTextElement,
  type ThemeFrame,
} from '@core/schema/screens/theme';
import type {ThemeElementId, ThemeId} from '@core/schema/common/ids';
import {
  SLIDE_LIMITS,
  type Slide,
  type SlideBoxOverride,
} from '@core/schema/slides/slide';
import {
  pinElement,
  resolveThemeScreen,
  withoutFrameConstraints,
} from '@core/theme';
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

/** Whether the slide has any local box styling or object positions. */
export function hasSlideLook(slide: Slide): boolean {
  return (
    Object.keys(slide.boxOverrides ?? {}).length > 0 ||
    Object.keys(slide.elementFrames ?? {}).length > 0
  );
}

/** Releases all boxes and objects on a slide back to their theme. */
export function resetSlideLook(slide: Slide): Slide {
  if (!hasSlideLook(slide)) return slide;
  const {boxOverrides: _boxes, elementFrames: _frames, ...rest} = slide;
  return rest;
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

/** Whether all of these frame keys fit in the slide's override record. */
export function canAddElementFrames(
  slide: Slide,
  keys: Iterable<string>,
): boolean {
  return (
    new Set([...Object.keys(slide.elementFrames ?? {}), ...keys]).size <=
    SLIDE_LIMITS.elementFrames
  );
}

/** Saves a set of object frames together, within the slide's storage limit. */
export function withElementFrames(
  slide: Slide,
  changes: ReadonlyMap<string, ThemeFrame>,
): Slide {
  if (changes.size === 0 || !canAddElementFrames(slide, changes.keys())) {
    return slide;
  }
  const elementFrames = {
    ...slide.elementFrames,
    ...Object.fromEntries(changes),
  };
  return sameJson(slide.elementFrames, elementFrames)
    ? slide
    : {...slide, elementFrames};
}

/** Releases one slide object back to the theme's frame. */
export function resetElementFrame(slide: Slide, id: string): Slide {
  const {elementFrames, ...rest} = slide;
  if (elementFrames === undefined || !Object.hasOwn(elementFrames, id)) {
    return slide;
  }
  const {[id]: _removed, ...kept} = elementFrames;
  return Object.keys(kept).length === 0 ? rest : {...rest, elementFrames: kept};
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

/** Identifies the object in the theme layout that owns it. */
export function elementFrameKey(
  theme: ThemeId,
  source: Screen['id'] | Screen['kind'],
  id: ThemeElementId,
): string {
  return `${theme}:${source}:${id}`;
}

/** Resolves a theme screen and applies the slide's local object edits. */
export function slideScreenOf(
  theme: ThemeFile,
  screen: Pick<Screen, 'id' | 'kind'>,
  {
    boxOverrides,
    elementFrames,
  }: {
    readonly boxOverrides?: Slide['boxOverrides'];
    readonly elementFrames?: Slide['elementFrames'];
  } = {},
): OwnThemeScreen | null {
  const resolved = resolveThemeScreen(theme, screen);
  if (resolved === null) return null;
  const {layout, usesAudience, source} = resolved;
  if (
    (!usesAudience || boxOverrides === undefined) &&
    elementFrames === undefined
  ) {
    return layout;
  }
  const detached = new Set<string>();
  const elements = layout.elements.map(element => {
    const name =
      usesAudience && element.kind === 'text'
        ? boxOfTextElement(theme, element)
        : undefined;
    const entry =
      name === undefined || boxOverrides === undefined
        ? undefined
        : boxOverrideOf({boxOverrides}, name);
    const styled =
      element.kind === 'text' && entry !== undefined
        ? mergeBox(element, entry)
        : element;
    const frame =
      elementFrames?.[elementFrameKey(theme.id, source, element.id)];
    if (frame !== undefined || entry?.frame !== undefined) {
      detached.add(element.id);
    }
    return frame === undefined ? styled : pinElement(styled, frame);
  });
  return withoutFrameConstraints({...layout, elements}, detached);
}
