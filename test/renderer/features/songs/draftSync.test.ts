import {it, expect, onTestFinished, vi} from 'vitest';
import {
  editorFixture,
  editorSong,
} from '@fixtures/renderer/features/songs/editorFixture';
import type {SongChange} from '@core/schema/services/contentDocuments';
import {
  closeSongDraft,
  editSong,
  openSongDraft,
  startSongDraftSync,
  useSongDraft,
} from '@renderer/features/songs/draft';

function setup() {
  const {api} = editorFixture();
  const report = vi.fn<Parameters<typeof startSongDraftSync>[1]>();
  let push: (change: SongChange) => void = () => undefined;
  const stop = startSongDraftSync(
    {
      ...api,
      songs: {
        ...api.songs,
        subscribe: listener => {
          push = listener;
          return () => undefined;
        },
      },
    },
    report,
  );
  onTestFinished(() => {
    stop();
    closeSongDraft();
  });
  const original = editorSong(1);
  openSongDraft(original);
  const document = {
    ...original,
    revision: original.revision + 1,
    song: {...original.song, title: 'Outside'},
  };
  return {
    report,
    document,
    send: (next: SongChange['document']) =>
      push({songId: original.song.id, document: next, external: true}),
  };
}

it('follows a clean document silently', () => {
  const {report, document, send} = setup();
  send(document);
  expect(useSongDraft.getState().draft?.song.title).toBe('Outside');
  expect(report).not.toHaveBeenCalled();
});

it.each(['change', 'removal'])(
  'keeps the unsaved draft and names it once on external %s',
  kind => {
    const {report, document, send} = setup();
    editSong(song => ({...song, title: 'Draft'}));
    const before = useSongDraft.getState().draft;
    send(kind === 'change' ? document : null);
    expect(useSongDraft.getState().draft?.song.title).toBe('Draft');
    expect(useSongDraft.getState().draft?.past).toEqual(before?.past);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]?.[0].title).toContain('Draft');
  },
);
