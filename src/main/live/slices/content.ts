import type {LiveSlidePosition, SlideLayer} from '@core/schema/live/live';
import {sameJson} from '@core/common/sameJson';
import {messageTextForScreen} from '@core/overlays';
import {
  setLayer,
  withLayers,
  withClearSnapshots,
  type LiveHistory,
  mediaPictureUndo,
} from '../history';
import {defineSlice} from '../slice';
import {
  showBackground,
  showMedia,
  transportMedia,
  withShownBackground,
} from '../media/mediaLayer';

function slidePosition({
  itemId,
  slideId,
  position,
}: LiveSlidePosition): LiveSlidePosition {
  return {itemId, slideId, position};
}

function setSlide(history: LiveHistory, slide: SlideLayer): LiveHistory {
  const {item} = history.state;
  if (item?.score && item.contentCleared && item.id === slide.itemId) {
    const {contentCleared: _cleared, ...live} = item;
    history = {...history, state: {...history.state, item: live}};
  }
  const shown = setLayer(history, 'slide', slide);
  if (history.state.themePicturesCleared !== true) return shown;
  const capture = history.clearSnapshots?.media ?? history.clearSnapshots?.all;
  const undo =
    history.undo?.themePicturesCleared === false
      ? mediaPictureUndo(history.undo, shown.state.layers)
      : null;
  const captured =
    capture?.themePicturesCleared === false
      ? withClearSnapshots(shown, {
          media: mediaPictureUndo(capture, shown.state.layers),
        })
      : shown;
  return undo === null
    ? captured
    : {...captured, undo, state: {...captured.state, canUndo: true}};
}

/** Puts content on a layer: a slide, a background, or a message. */
export const contentSlice = defineSlice({
  commands: [
    'slide.show',
    'slide.update',
    'media.show',
    'media.play',
    'media.pause',
    'media.seek',
    'media.restart',
    'message.show',
    'black.toggle',
  ],
  initial: {layers: {slide: null, media: null, message: null}},
  reduce: (history, command, context) => {
    switch (command.type) {
      case 'slide.update': {
        const {layers, item} = history.state;
        const slide = layers.slide;
        if (
          slide?.itemId !== command.slide.itemId ||
          slide.slideId !== command.slide.slideId ||
          item?.contentCleared === true
        ) {
          return history;
        }
        // NOTE(0913vision): The slide stays the same output; only what it shows
        // is new, so a running transition goes on.
        const updated: SlideLayer = {
          ...withShownBackground(command.slide, context),
          ...(slide.transitionStartedAt === undefined
            ? {}
            : {transitionStartedAt: slide.transitionStartedAt}),
          ...(slide.reverseTransition === undefined
            ? {}
            : {reverseTransition: slide.reverseTransition}),
        };
        if (sameJson(slide, updated)) return history;
        const {undo} = history;
        const saved = undo?.layers.slide;
        const shown = withLayers(
          history,
          {...layers, slide: updated},
          undo !== null &&
            saved?.itemId === slide.itemId &&
            saved.slideId === slide.slideId
            ? {...undo, layers: {...undo.layers, slide: updated}}
            : undo,
        );
        return sameJson(
          [slide.background, slide.theme],
          [updated.background, updated.theme],
        )
          ? shown
          : showBackground(shown, updated, {context});
      }
      case 'black.toggle':
        return {
          ...history,
          state: {
            ...history.state,
            blackScreen: !history.state.blackScreen,
            version: history.state.version + 1,
          },
        };
      case 'slide.show': {
        const previous = history.state.layers.slide;
        const incoming = withShownBackground(command.slide, context);
        const changed =
          previous?.itemId !== incoming.itemId ||
          previous.slideId !== incoming.slideId ||
          history.state.blackScreen === true;
        const effect =
          incoming.reverseTransition !== undefined
            ? incoming.reverseTransition
            : incoming.transition;
        const {transitionStartedAt: _start, ...slide} = incoming;
        // NOTE(0913vision): A slide shown again while its transition runs has
        // none any more: it is shown whole at once, as PowerPoint does.
        let shown = setSlide(
          showBackground(history, incoming, {context, entering: true}),
          changed && effect != null && effect.kind !== 'none'
            ? {...slide, transitionStartedAt: context.now}
            : slide,
        );
        if (shown.state.blackScreen === true) {
          shown = {
            ...shown,
            state: {
              ...shown.state,
              blackScreen: false,
              version: shown.state.version + 1,
            },
          };
        }
        const from = previous ?? history.state.slideMove?.to ?? null;
        if (from?.itemId === slide.itemId && from.slideId === slide.slideId) {
          return shown;
        }
        return {
          ...shown,
          state: {
            ...shown.state,
            slideMove: {
              version: shown.state.version,
              from: from === null ? null : slidePosition(from),
              to: slidePosition(slide),
              origin: command.origin ?? 'navigation',
            },
          },
        };
      }
      case 'media.play':
      case 'media.pause':
      case 'media.seek':
      case 'media.restart':
        return transportMedia(history, command, context);
      case 'media.show':
        return context.apply(
          showMedia(history, {...command.media, chosen: true}, context.now),
          {type: 'media.properties.refresh'},
        );
      case 'message.show': {
        const shown = setLayer(history, 'message', command.message);
        if (shown.state.stageMessage == null) return shown;
        const document = context.settings?.get('screens');
        const replacesStage =
          command.message.items === undefined ||
          (document?.name === 'screens' &&
            document.value.screens.some(
              screen =>
                screen.kind === 'stage' &&
                messageTextForScreen(command.message, screen.id) !== null,
            ));
        return replacesStage
          ? {...shown, state: {...shown.state, stageMessage: null}}
          : shown;
      }
    }
  },
});
