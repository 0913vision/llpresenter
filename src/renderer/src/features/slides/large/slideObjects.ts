import type {ElementFrame} from '@core/canvas';
import type {ThemeElementId} from '@core/schema/common/ids';
import {THEME_CANVAS, type Screen} from '@core/schema/screens/screens';
import type {ThemeElement, ThemeFile} from '@core/schema/screens/theme';
import type {Slide} from '@core/schema/slides/slide';
import {
  boxOfTextElement,
  canAddBoxOverride,
  elementFrameKey,
  withBoxOverride,
  withElementFrames,
} from '@core/slides';
import {drawnFrame, type ThemePlacement} from '@core/theme';
import type {ThemeDrawing} from '@renderer/rendering/theme/shownTexts';

export const SLIDE_CANVAS_FRAME = {
  x: 0,
  y: 0,
  w: THEME_CANVAS.width,
  h: THEME_CANVAS.height,
};

export interface SlideObject {
  readonly id: ThemeElementId;
  readonly element: ThemeElement;
  readonly frameKey: string;
  readonly frame: ElementFrame;
  readonly name?: string | undefined;
}

/** The rendered object frames and any legacy audience box keys. */
export function slideObjects(
  drawing: ThemeDrawing | null,
  placement: ThemePlacement,
  {
    theme,
    source,
  }: {
    readonly theme: ThemeFile;
    readonly source: Screen['kind'] | Screen['id'] | undefined;
  },
): ReadonlyMap<string, SlideObject> {
  if (drawing === null || source === undefined) return new Map();
  const {screen} = drawing;
  const names = new Map<ThemeElementId, string>();
  for (const element of screen.elements) {
    const name =
      source === 'audience' && element.kind === 'text'
        ? boxOfTextElement(theme, element)
        : undefined;
    if (name !== undefined) names.set(element.id, name);
  }
  const counts = Object.groupBy(names.values(), name => name);
  return new Map(
    screen.elements.map(element => {
      const name = names.get(element.id);
      return [
        element.id,
        {
          id: element.id,
          element,
          frameKey: elementFrameKey(theme.id, source, element.id),
          frame: drawnFrame(screen, element, placement),
          name:
            name !== undefined && counts[name]?.length === 1 ? name : undefined,
        },
      ];
    }),
  );
}

export interface SlideObjectMove {
  readonly object: SlideObject;
  readonly frame: ElementFrame;
}

/** Applies a gesture or alignment as a single edit to the slide. */
export function withObjectFrame(
  slide: Slide,
  {object, frame}: SlideObjectMove,
): Slide {
  return usesNamedFrame(slide, object) && object.name !== undefined
    ? withBoxOverride(slide, object.name, {frame})
    : withElementFrames(slide, new Map([[object.frameKey, frame]]));
}

/** Whether an audience box can use its existing frame slot. */
export function usesNamedFrame(slide: Slide, object: SlideObject): boolean {
  return (
    object.name !== undefined &&
    slide.elementFrames?.[object.frameKey] === undefined &&
    canAddBoxOverride(slide, object.name)
  );
}
