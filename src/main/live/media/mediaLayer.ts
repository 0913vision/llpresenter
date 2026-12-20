import type {MediaChoice, SlideLayer} from '@core/schema/live/live';
import {backgroundProgress, mediaLoops} from '@core/media';
import {sameJson} from '@core/common/sameJson';
import type {SlideBackground} from '@core/schema/screens/theme';
import {
  setLayer,
  withLayers,
  endThemePictureClear,
  type LiveHistory,
} from '../history';
import type {SliceContext} from '../slice';

/** Puts media on its layer; the same one keeps playing from where it is. */
export function showMedia(
  history: LiveHistory,
  choice: MediaChoice,
  now: number,
): LiveHistory {
  if (choice.chosen === true) history = endThemePictureClear(history);
  const current = history.state.layers.media;
  if (current?.mediaId !== choice.mediaId) {
    return setLayer(history, 'media', {...choice, startedAt: now});
  }
  // NOTE(0913vision): The same background shown again keeps playing from
  // where it is, so it keeps its start time (docs/spec/03-output.md).
  if (
    current.loop === choice.loop &&
    current.itemId === choice.itemId &&
    current.title === choice.title &&
    current.chosen === choice.chosen
  ) {
    return history;
  }
  const {
    itemId: _itemId,
    title: _title,
    chosen: _chosen,
    ...playback
  } = current;
  return setLayer(history, 'media', {...playback, ...choice});
}

/**
 * The slide as it goes out: one whose own background file is missing shows
 * the background of its theme instead (spec 08 "Missing media
 * file"), so the screens never try a file that is gone.
 */
export function withShownBackground(
  slide: SlideLayer,
  context: Pick<SliceContext, 'isMissingMedia'>,
): SlideLayer {
  const {background} = slide;
  if (
    background?.kind !== 'media' ||
    context.isMissingMedia?.(background.media) !== true
  ) {
    return slide;
  }
  const {background: _missing, ...shown} = slide;
  return shown;
}

/** Puts what is behind a slide on the media layer. */
export function showBackground(
  history: LiveHistory,
  slide: SlideLayer,
  {context}: {readonly context: SliceContext},
): LiveHistory {
  const background: SlideBackground = slide.background ??
    context.themes?.background({theme: slide.theme, texts: slide.texts}) ?? {
      kind: 'none',
    };
  const previous = history.state.layers.slide;
  const previousBackground =
    history.state.themeOutput?.background ?? previous?.background;
  const sameBackground =
    (previous?.itemId ?? history.state.slideMove?.to.itemId) === slide.itemId &&
    (history.state.item == null || history.state.item.id === slide.itemId) &&
    sameJson(previousBackground, background);
  if (history.state.layers.media === null && sameBackground) {
    return history;
  }
  if (!sameBackground) history = endThemePictureClear(history);
  const library = context.audioMedia?.();
  const orderMedia =
    slide.kind === 'media' ||
    (history.state.item?.id === slide.itemId &&
      history.state.item.kind === 'media');
  const choice = backgroundChoice(background, context, orderMedia);
  if (choice !== null) {
    const current = history.state.layers.media;
    let shown = showMedia(
      history,
      {...choice, itemId: slide.itemId},
      context.now,
    );
    if (
      orderMedia &&
      current?.mediaId === choice.mediaId &&
      current.loop !== choice.loop &&
      library !== undefined
    ) {
      const progress = backgroundProgress(current, library.items, context.now);
      if (progress !== null && shown.state.layers.media !== null) {
        shown = setLayer(shown, 'media', {
          ...shown.state.layers.media,
          startedAt: context.now,
          positionSeconds: Math.max(
            0,
            progress.positionSeconds - (current.properties?.in ?? 0),
          ),
        });
      }
    }
    return context.apply(shown, {type: 'media.properties.refresh'});
  }
  const current = history.state.layers.media;
  if (current === null) return history;
  // NOTE(0913vision): A background the operator put on stays for the slides of
  // an item that have none, until the item ends or its file is gone.
  const stays =
    background.kind === 'none' &&
    current.chosen === true &&
    history.state.layers.slide?.itemId === slide.itemId &&
    (library === undefined ||
      library.items.some(item => item.id === current.mediaId));
  return stays ? history : setLayer(history, 'media', null);
}

function backgroundChoice(
  background: SlideBackground,
  context: SliceContext,
  orderMedia = false,
): MediaChoice | null {
  if (
    background.kind !== 'media' ||
    context.isMissingMedia?.(background.media) === true
  ) {
    return null;
  }
  const item = context
    .audioMedia?.()
    .items.find(entry => entry.id === background.media);
  return {
    mediaId: background.media,
    loop:
      background.loop ??
      (!orderMedia && (item === undefined || mediaLoops(item))),
  };
}

/** Puts standby's background on the same layer as a slide's background. */
export function showStandbyBackground(
  history: LiveHistory,
  background: SlideBackground,
  context: SliceContext,
): LiveHistory {
  const choice = backgroundChoice(background, context);
  const media = choice === null ? null : {...choice, startedAt: context.now};
  return context.apply(
    withLayers(history, {...history.state.layers, media}, history.undo),
    {type: 'media.properties.refresh'},
  );
}
