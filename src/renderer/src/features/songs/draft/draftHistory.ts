import {
  restoreSelection,
  editSelections,
  type FieldPositions,
  type EditSelection,
} from '@core/common/undoHistory';
import {
  undoTimeline,
  type UndoPlace,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';
import type {Song} from '@core/schema/songs/song';
import {withSongTitle, propagateScoreLyrics} from '@core/slides';
import {deckSelection} from '../../slides/deckSelection';
import {amendedDraft, editedDraft, replayedDraft} from '../songDraftModel';
import {draftView as view, useSongDraft} from './draftStore';

/**
 * The open song's steps, as a history of the window's 실행 취소. They are
 * made in the 라이브러리 tab, so they run back only there. Its
 * steps go with the draft: a song opened, saved anew or closed starts anew.
 */
let lastPlace: UndoPlace | undefined;
export const songUndoHistory: UndoOwner = {
  place: () => lastPlace,
  replay: kind => Promise.resolve(replaySong(kind)),
};
useSongDraft.subscribe((state, before) => {
  const draft = state.draft;
  const prior = before.draft;
  if (draft === prior) return;
  const fresh =
    draft?.song.id !== prior?.song.id ||
    draft === null ||
    (draft.past.length === 0 && draft.future.length === 0);
  if (fresh) undoTimeline.forget(songUndoHistory);
});

/** Puts the steps of a song that came back with its history into the window's 실행 취소. */
export function resumeSongHistory(steps: number): void {
  undoTimeline.resume(songUndoHistory, steps, 'library');
}

/** Changes the song and every step of its history alike. */
export function amend(change: (song: Song) => Song): void {
  const {draft} = view();
  if (draft === null) return;
  useSongDraft.setState({draft: amendedDraft(draft, change)});
}

/** Changes the song that is open. */
export function editSong(
  change: (song: Song) => Song,
  key?: string,
  selection?: EditSelection,
): void {
  const {draft} = view();
  if (draft === null || draft.document?.access === 'readOnly') return;
  const edited = change(draft.song);
  if (edited === draft.song) return;
  const after =
    edited.score && edited.slides !== draft.song.slides
      ? {
          ...edited,
          slides: propagateScoreLyrics(draft.song.slides, edited.slides),
        }
      : edited;

  const positions = editSelections(deckSelection(draft.song), selection);
  const next = editedDraft(draft, after, {
    key,
    time: Date.now(),
    beforeSelection: positions.before,
    afterSelection: positions.after,
  });
  useSongDraft.setState({draft: next});
  // NOTE(0913vision): Typing that goes on in one field stays one step, so
  // only a step of its own is a new step of the window's 실행 취소.
  const goesOn =
    next.past.length === draft.past.length &&
    next.past.at(-1)?.before === draft.past.at(-1)?.before;
  // NOTE(0913vision): A song opens into the 라이브러리 tab from anywhere, and
  // its first step can come before that tab shows.
  if (!goesOn) undoTimeline.record(songUndoHistory, 'library');
}

/** Renames the song, and the title slide that shows its name. */
export function editSongTitle(title: string, positions?: FieldPositions): void {
  editSong(
    song => ({
      ...song,
      title,
      slides: song.score
        ? song.slides
        : withSongTitle(song.slides, song.title, title),
    }),
    'title',
    positions,
  );
}

/**
 * Steps the draft back or forward through its history.
 *
 * @returns Whether there was a step.
 */
export function replaySong(kind: 'undo' | 'redo'): boolean {
  const {draft} = view();
  const replayed = draft === null ? null : replayedDraft(draft, kind);
  if (replayed === null) return false;
  const step = (kind === 'undo' ? draft?.past : draft?.future)?.at(-1);
  const recorded =
    kind === 'undo' ? step?.beforeSelection : step?.afterSelection;
  const selection =
    recorded?.field?.surface === 'title'
      ? recorded
      : restoreSelection(replayed.song.slides, recorded);
  lastPlace =
    selection === undefined
      ? undefined
      : {
          kind: 'deck',
          deckId: replayed.song.id,
          selection,
          slides: replayed.song.slides,
        };
  useSongDraft.setState({draft: replayed});
  return true;
}

/** Follows a rename of a label in slides that are not saved yet. */
export function renameDraftLabel(from: string, to: string): void {
  amend(song => ({
    ...song,
    slides: song.slides.map(slide =>
      slide.label === from ? {...slide, label: to} : slide,
    ),
  }));
}
