import {verseFailed} from './verseLookup';
import {logFailure} from '@renderer/platform/logFailure';
import type {VerseDirection} from '@core/bible';
import type {BiblePassage} from '@core/schema/bible/biblePassage';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {currentLiveInput, useLive, withLiveInput} from '@renderer/session/live';
import {outputTile} from '@renderer/session/show/show';
import {quickIsLive} from '@renderer/session/show/quickReturn';
import {
  bibleSourceFor,
  liveTileIndex,
  projectedLiveCursor,
  tilesForView,
} from '@renderer/session/show/showLibrary';
import {type ShowView, useShow} from '@renderer/session/show/showStore';
import {
  bibleSource,
  type BibleDisplay,
  type BibleSource,
} from '@renderer/session/show/bibleSource';
import {
  beginOutputRequest,
  isOutputRequestCurrent,
} from '@renderer/session/show/showOutput';
import {openBiblePassage} from '../passageActions';
import {lookupAdjacentPassage} from './lookupAdjacentPassage';
import {passageReply} from '../passageText';

/** The passage an item shows, as if it had been opened by itself. */
async function openedPassage(
  view: ShowView,
  itemId: string,
  current: () => boolean,
): Promise<BibleSource | null> {
  const source = bibleSourceFor(view, itemId);
  if (source !== null) return source;
  const row = view.rows.find(entry => entry.id === itemId);
  const passage: BiblePassage | undefined =
    row !== undefined && 'passage' in row ? row.passage : undefined;
  if (passage === undefined) return null;
  const reply = await passageReply(passage);
  if (!reply?.result.ok) {
    if (current()) {
      verseFailed(
        reply?.result.ok === false ? reply.result.error.message : undefined,
      );
    }
    return null;
  }
  return bibleSource(`bible:${crypto.randomUUID()}`, reply.result.value, {
    verseNumbers: passage.verseNumbers,
    translationName: passage.translationName,
    transition: passage.transition,
    enteredRef: passage.ref,
    enteredTranslation: passage.translation,
    slides: tilesForView(view, itemId).flatMap(tile =>
      tile.slide.verse === undefined ? [] : [tile.slide],
    ),
  });
}

/** The slide that shows the verse a passage grew by, on its own side. */
function edgeIndex(
  source: BibleSource,
  passage: BibleLookupPassage,
  direction: VerseDirection,
): number {
  const edge = passage.verses.at(direction === 'previous' ? 0 : -1);
  return source.tiles.findIndex(
    ({slide}) =>
      slide.verse !== undefined &&
      slide.verse.chapter === edge?.chapter &&
      slide.verse.verse === edge.verse,
  );
}

/**
 * Outputs the verse beside the live one in the open passage. On the passage's
 * first or last verse, it adds the adjacent verse to the passage first, so no
 * verse is skipped.
 */
export async function outputAdjacentBibleVerse(
  direction: VerseDirection,
): Promise<void> {
  const initial = useShow.getState();
  const slide = useLive.getState().state?.layers.slide ?? null;
  const itemId = initial.openItemId;
  const liveIndex = liveTileIndex(initial, slide);
  if (!window.llp || itemId === null || liveIndex === null) return;
  const tiles = tilesForView(initial, itemId);
  const beside = direction === 'previous' ? liveIndex - 1 : liveIndex + 1;
  if (tiles[liveIndex]?.slide.verse === undefined) {
    if (tiles[beside] !== undefined) outputTile({itemId, index: beside});
    return;
  }
  if (tiles[beside]?.slide.verse !== undefined) {
    outputTile({itemId, index: beside});
    return;
  }
  await extendLivePassage(direction, 'adjacent');
}

type Extension = 'adjacent' | 'quick-step' | 'quick-attach';

/**
 * Steps the live quick passage even while the reference input previews a
 * different passage. At the edge it grows in the same chapter.
 *
 * @returns Whether there is a live quick passage to handle the key.
 */
export function stepLiveQuickBible(direction: VerseDirection): boolean {
  const view = useShow.getState();
  const slide = useLive.getState().state?.layers.slide ?? null;
  const cursor = projectedLiveCursor(view, slide);
  if (cursor === null || !quickIsLive()) return false;
  const index = cursor.index + (direction === 'next' ? 1 : -1);
  if (tilesForView(view, cursor.itemId)[index] !== undefined) {
    outputTile(
      {...cursor, index},
      {
        reverseTransition:
          direction === 'previous' ? (slide?.transition ?? null) : undefined,
      },
    );
  } else {
    requestQuickExtension(direction, 'quick-step', cursor.itemId);
  }
  return true;
}

/** Handles a quick Bible key while its passage is open and live. */
export function extendQuickBible(
  direction: VerseDirection,
  action: 'quick-step' | 'quick-attach',
): boolean {
  const view = useShow.getState();
  const slide = useLive.getState().state?.layers.slide ?? null;
  const source = bibleSourceFor(view, view.openItemId);
  if (source === null || slide?.itemId !== source.id || !quickIsLive()) {
    return false;
  }
  const index = liveTileIndex(view, slide);
  if (index === null) return false;
  const edge = direction === 'previous' ? 0 : source.tiles.length - 1;
  if (action === 'quick-step' && index !== edge) return false;
  requestQuickExtension(direction, action, source.id);
  return true;
}

function requestQuickExtension(
  direction: VerseDirection,
  action: Exclude<Extension, 'adjacent'>,
  itemId: string,
): void {
  extendLivePassage(direction, action, itemId).catch((cause: unknown) =>
    logFailure(window.llp, 'Could not handle a quick Bible verse key', cause),
  );
}

async function extendLivePassage(
  direction: VerseDirection,
  action: Extension,
  itemId = useShow.getState().openItemId,
): Promise<void> {
  const input = currentLiveInput();
  const api = window.llp;
  const initial = useShow.getState();
  const slide = useLive.getState().state?.layers.slide;
  if (!api || itemId === null || slide === undefined) return;
  const request = beginOutputRequest();
  const commandVersion = useLive.getState().commandVersion;
  const current = (): boolean => {
    const view = useShow.getState();
    const live = useLive.getState().state?.layers.slide;
    return (
      isOutputRequestCurrent(request, commandVersion) &&
      view.serviceId === initial.serviceId &&
      view.openItemId === initial.openItemId &&
      view.selectedTile === initial.selectedTile &&
      bibleSourceFor(view, itemId) === bibleSourceFor(initial, itemId) &&
      live?.itemId === slide?.itemId &&
      live?.slideId === slide?.slideId
    );
  };
  try {
    const source = await openedPassage(initial, itemId, current);
    if (source === null || !current()) return;
    const expanded = await lookupAdjacentPassage({
      passage: source.passage,
      direction,
      scope: action === 'adjacent' ? 'book' : 'chapter',
      lookup: request => api.bible.lookup(request),
      current,
    });
    if (!current() || expanded === null) return;
    const display: BibleDisplay = {
      source: source.source,
      verseNumbers: source.verseNumbers,
      translationName: source.translationName,
      transition: source.transition,
      review: false,
      enteredRef: source.enteredRef ?? source.passage.ref,
      enteredTranslation:
        source.enteredTranslation ?? source.passage.translation,
      quickKeyboardRef:
        action === 'adjacent' ? source.quickKeyboardRef : expanded.ref,
    };
    const opened = openBiblePassage(expanded, display, {
      before: source,
      keepsVerse: action === 'quick-attach',
    });
    if (action === 'quick-attach') return;
    withLiveInput(input, () =>
      outputTile({
        itemId: opened.id,
        index: Math.max(0, edgeIndex(opened, expanded, direction)),
      }),
    );
  } catch (cause) {
    if (current()) {
      logFailure(api, 'Could not output an adjacent Bible verse', cause);
    }
  }
}
