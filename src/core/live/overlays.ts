import type {
  ItemOverlay,
  PlacedOverlay,
} from '@core/schema/services/itemOverlays';
import type {LiveItem} from '@core/schema/live/liveTheme';
import type {Slide} from '@core/schema/slides/slide';
import {normalizeOverlayRanges} from '@core/overlays';
import {
  isAnyOutputOn,
  type LiveState,
  type MediaLayer,
} from '@core/schema/live/live';

/** Whether an output can still read this media file. */
export function mediaInUse(state: LiveState, id: string): boolean {
  const {media, audio, prop, slide} = state.layers;
  if (audio?.mediaId === id) return true;
  if (!isAnyOutputOn(state)) return false;
  if (
    media?.mediaId === id ||
    prop?.items?.some(
      ({content}) => content.kind === 'image' && content.media === id,
    )
  ) {
    return true;
  }
  const background = slide?.background ?? state.themeOutput?.background;
  if (background?.kind === 'media' && background.media === id) return true;
  if (
    Object.keys(state.outputs).some(screen => {
      const content = state.outputs[screen]
        ? liveOverlay(state.item, screen)?.content
        : undefined;
      return (
        content !== undefined && 'media' in content && content.media === id
      );
    })
  ) {
    return true;
  }
  const theme = state.themeOutput?.theme;
  if (!theme || state.themePicturesCleared) return false;
  return [
    ...Object.values(theme.screens),
    ...Object.values(theme.others ?? {}),
  ].some(
    screen =>
      screen.mode === 'own' &&
      screen.elements.some(
        element => element.kind === 'picture' && element.media === id,
      ),
  );
}

/** The overlays of an item at the positions of their slides. */
export function placedOverlays(
  overlays: readonly ItemOverlay[] | undefined,
  slides: readonly Slide[],
): readonly PlacedOverlay[] {
  const at = new Map(slides.map((slide, index) => [slide.id, index + 1]));
  return normalizeOverlayRanges(
    (overlays ?? []).flatMap(overlay => {
      const from = at.get(overlay.from);
      const to = at.get(overlay.to);
      return from === undefined || to === undefined
        ? []
        : [{...overlay, from: Math.min(from, to), to: Math.max(from, to)}];
    }),
  );
}

/** The same overlays on the slides at their positions. */
export function storedOverlays(
  placed: readonly PlacedOverlay[],
  slides: readonly Slide[],
): readonly ItemOverlay[] {
  return placed.flatMap(overlay => {
    const from = slides[overlay.from - 1]?.id;
    const to = slides[overlay.to - 1]?.id;
    return from === undefined || to === undefined
      ? []
      : [{...overlay, from, to}];
  });
}

/** The overlay of an item that a screen shows on its live slide. */
export function liveOverlay(
  item: LiveItem | null | undefined,
  screenId: string,
): PlacedOverlay | undefined {
  if (item == null || item.contentCleared === true) return undefined;
  if (item.slidePosition === undefined) return undefined;
  const position = item.slidePosition + 1;
  return item.overlays?.find(
    overlay =>
      overlay.from <= position &&
      overlay.to >= position &&
      overlay.screens.some(screen => screen === screenId),
  );
}

/** A slide background opts into sound independently of the media item. */
export function backgroundAudible({
  item,
  layers,
  outputs,
  themeOutput,
}: LiveState): boolean {
  if (!Object.values(outputs).includes(true)) return false;
  const {media, slide} = layers;
  if (item?.kind === 'media') {
    return (
      media === null ||
      media.itemId === item.id ||
      (item.source === 'external' && media.mediaId === item.id)
    );
  }
  if (media === null || media.chosen || (slide === null && item == null)) {
    return false;
  }
  const background = slide?.background ?? themeOutput?.background;
  return (
    background?.kind === 'media' &&
    background.media === media.mediaId &&
    background.sound === true
  );
}

/** The sound of an overlay, owned by one window for every screen. */
export function overlayAudio(state: LiveState): MediaLayer | null {
  const item = state.item ?? null;
  for (const [screen, on] of Object.entries(state.outputs)) {
    if (!on) continue;
    const content = liveOverlay(item, screen)?.content;
    if (content === undefined || !('media' in content) || !content.sound) {
      continue;
    }
    return {
      mediaId: content.media,
      loop: content.loop,
      startedAt: item?.overlayStartedAt ?? item?.startedAt ?? 0,
      properties: {speed: 1, fit: 'fit', volume: 100, audio: true},
    };
  }
  return null;
}
