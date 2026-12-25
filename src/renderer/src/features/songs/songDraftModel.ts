import {sameJson} from '@core/common/sameJson';
import {withTypedUndoStep, type ListSelection} from '@core/common/undoHistory';
import type {
  LibrarySong,
  SongDocument,
} from '@core/schema/services/contentDocuments';
import {songSlidesOf, type Song} from '@core/schema/songs/song';
import {
  importLimitReason,
  EMPTY_TITLE_REASON,
  LONG_TITLE_REASON,
  normalizeSongTitle,
  SONG_TITLE_LIMIT,
  songTitleReason,
} from '@core/songs';

/** One change of a draft: the song before and after it. */
export interface SongStep {
  readonly before: Song;
  readonly beforeSelection?: ListSelection | undefined;
  readonly afterSelection?: ListSelection | undefined;
  readonly after: Song;
  /** The field typed in; typing in it again soon adds to this step. */
  readonly key?: string | undefined;
  readonly time: number;
}

/** A song of the library that is being edited, until it is saved. */
export interface SongDraft {
  /** The editor's deck stays mounted when the first save assigns a file ID. */
  readonly editorId: Song['id'];
  readonly song: Song;
  /** What its file has; none for a song that was never saved. */
  readonly document: SongDocument | null;
  /** It was read from a file or the clipboard, and is lost unless it is saved. */
  readonly imported: boolean;
  readonly past: readonly SongStep[];
  readonly future: readonly SongStep[];
}

/**
 * A song as the editor shows it: its title slide first among its slides, as it
 * was before the file kept the title apart; saving splits it again.
 */
export function editingSong(song: Song): Song {
  if (song.titleSlide === undefined) return song;
  const {titleSlide: _titleSlide, ...rest} = song;
  return {...rest, slides: songSlidesOf(song)};
}

/** A draft of `song` with no history. */
export function freshDraft(
  song: Song,
  document: SongDocument | null,
  imported = false,
): SongDraft {
  return {
    editorId: song.id,
    song: editingSong(song),
    document,
    imported,
    past: [],
    future: [],
  };
}

/** Whether a draft has changes its file does not have. */
export function isUnsaved(draft: SongDraft): boolean {
  return (
    draft.document === null ||
    !sameJson(draft.song, editingSong(draft.document.song))
  );
}

/**
 * Why a draft can't have its title: a song of the 라이브러리 by the title rule;
 * a new import also within what an import may hold, since its title is asked
 * against the 라이브러리 when it is saved.
 */
export function songTitleProblem(
  draft: SongDraft,
  library: readonly LibrarySong[],
): string | undefined {
  if (draft.document !== null) {
    return songTitleReason(
      draft.song.title,
      draft.song.id,
      library.filter(entry => entry.score === draft.song.score),
    );
  }
  const title = normalizeSongTitle(draft.song.title);
  if (title === '') return EMPTY_TITLE_REASON;
  return title.length > SONG_TITLE_LIMIT
    ? LONG_TITLE_REASON
    : importLimitReason(draft.song);
}

/**
 * The draft with `after` as its song and one more step, which clears what
 * 다시 실행 had. Typing in the same field goes on in the last step, by the one
 * undo rule ({@link withTypedUndoStep}).
 */
export function editedDraft(
  draft: SongDraft,
  after: Song,
  {
    key,
    time,
    beforeSelection,
    afterSelection,
  }: {
    readonly key?: string | undefined;
    readonly time: number;
    readonly beforeSelection?: ListSelection | undefined;
    readonly afterSelection?: ListSelection | undefined;
  },
): SongDraft {
  const {past} = withTypedUndoStep(draft.past, {
    before: draft.song,
    beforeSelection,
    afterSelection,
    after,
    key,
    time,
  });
  return {...draft, song: after, past, future: []};
}

/** The draft one step back or forward; null when there is no step. */
export function replayedDraft(
  draft: SongDraft,
  kind: 'undo' | 'redo',
): SongDraft | null {
  const step = (kind === 'undo' ? draft.past : draft.future).at(-1);
  if (step === undefined) return null;
  return kind === 'undo'
    ? {
        ...draft,
        song: step.before,
        past: draft.past.slice(0, -1),
        future: [...draft.future, step],
      }
    : {
        ...draft,
        song: step.after,
        past: [...draft.past, step],
        future: draft.future.slice(0, -1),
      };
}

/** The draft with `change` made to its song and to every step of its history. */
export function amendedDraft(
  draft: SongDraft,
  change: (song: Song) => Song,
): SongDraft {
  const amended = (step: SongStep): SongStep => ({
    ...step,
    before: change(step.before),
    after: change(step.after),
  });
  return {
    ...draft,
    song: change(draft.song),
    past: draft.past.map(amended),
    future: draft.future.map(amended),
  };
}
