import {lyricsSlide} from '@fixtures/core/slides';
import {
  type LibrarySong,
  type SongChange,
  type SongDocument,
  parseSongDocument,
} from '@core/schema/services/contentDocuments';
import {createServiceId, createSongId} from '@core/schema/common/ids';
import {LIBRARY_SEARCH_LIMITS} from '@core/schema/songs/librarySearch';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {LibraryApi} from '@renderer/features/songs/library/useLibrary';

export function fixtureSong(number: number, title: string): SongDocument {
  const parsed = parseSongDocument({
    song: {
      format: 'llsong',
      schemaVersion: 1,
      id: createSongId(
        `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
      ),
      title,
      slides: [lyricsSlide(1, `Invented words ${number}`)],
    },
    revision: 1,
    access: 'editable',
  });
  if (!parsed.ok || parsed.value === null) {
    throw new Error('Invalid library fixture');
  }
  return parsed.value;
}

/** An in-memory gallery fixture with the same reads, edits, and pushes as main. */
export function libraryFixture(
  initial = [
    fixtureSong(1, '찬송 10'),
    fixtureSong(2, '만복의 근원 하나님'),
    fixtureSong(3, '찬송 2'),
  ],
) {
  const documents = new Map(
    initial.map(document => [document.song.id, document]),
  );
  const listListeners = new Set<(songs: readonly LibrarySong[]) => void>();
  const songListeners = new Set<(change: SongChange) => void>();
  let sequence = initial.length + 1;
  const deleted: SongDocument[] = [];
  const restored: SongDocument[] = [];
  const list = (): readonly LibrarySong[] =>
    [...documents.values()].map(document => ({
      id: document.song.id,
      title: document.song.title,
      ...(document.song.score ? {score: true as const} : {}),
      slideCount: document.song.slides.length,
      access: document.access,
      usedBy:
        document.song.id === initial[0]?.song.id
          ? [1, 2].map(number => ({
              id: createServiceId(
                `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
              ),
              name: `Invented service ${number}`,
            }))
          : [],
    }));
  const pushList = (entries = list()): void => {
    for (const listener of listListeners) listener(entries);
  };
  const pushSong = (change: SongChange): void => {
    for (const listener of songListeners) listener(change);
  };
  const api: LibraryApi = {
    services: {
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      subscribeList: () => () => undefined,
      subscribe: () => () => undefined,
    },
    songs: {
      list: () => Promise.resolve(list()),
      get: id =>
        Promise.resolve(
          [...documents.values()].find(document => document.song.id === id) ??
            null,
        ),
      subscribeList: listener => {
        listListeners.add(listener);
        return () => {
          listListeners.delete(listener);
        };
      },
      subscribe: listener => {
        songListeners.add(listener);
        return () => {
          songListeners.delete(listener);
        };
      },
    },
    library: {
      versions: async () => ({kind: 'list', versions: []}),
      folders: () => Promise.resolve([]),
      subscribeFolders: () => () => undefined,
      revealSong: () => undefined,
      search: ({query, offset = 0, limit = LIBRARY_SEARCH_LIMITS.default}) =>
        Promise.resolve({
          query,
          matches: list()
            .filter(song =>
              query === 'ㅁㅂㅇ'
                ? song.title === '만복의 근원 하나님'
                : song.title.toLowerCase().includes(query.toLowerCase()),
            )
            .slice(offset, offset + limit)
            .map(song => ({
              songId: song.id,
              title: song.title,
              slideCount: song.slideCount,
              match: {kind: 'title'},
            })),
        }),
    },
    content: {
      edit: (edit): Promise<EditResult> => {
        if (edit.type === 'song.create') {
          let title = '새 곡';
          let suffix = 2;
          while (list().some(song => song.title === title)) {
            title = `새 곡 ${suffix++}`;
          }
          const document = fixtureSong(sequence++, title);
          documents.set(document.song.id, {
            ...document,
            song: {
              ...document.song,
              slides: document.song.slides
                .slice(0, 1)
                .map(slide => ({...slide, lines: []})),
            },
          });
          pushList();
          return Promise.resolve({
            ok: true,
            value: {id: document.song.id, revision: document.revision},
          });
        }
        if (edit.type === 'song.update') {
          const current = documents.get(edit.song.id);
          if (current === undefined) {
            return Promise.resolve({
              ok: false,
              error: {reason: 'not-found', message: 'Missing gallery song'},
            });
          }
          if (
            list().some(
              song =>
                song.id !== edit.song.id && song.title === edit.song.title,
            )
          ) {
            return Promise.resolve({
              ok: false,
              error: {reason: 'duplicate-title', message: 'Duplicate title'},
            });
          }
          const revision = current.revision + 1;
          documents.set(edit.song.id, {...current, song: edit.song, revision});
          pushList();
          return Promise.resolve({
            ok: true,
            value: {id: edit.song.id, revision},
          });
        }
        if (edit.type === 'song.saveAs') {
          const created = fixtureSong(sequence++, edit.song.title);
          documents.set(created.song.id, {
            ...created,
            song: {...edit.song, id: created.song.id},
          });
          pushList();
          return Promise.resolve({
            ok: true,
            value: {id: created.song.id, revision: created.revision},
          });
        }
        if (edit.type === 'song.delete') {
          const old = documents.get(edit.songId);
          if (old) deleted.push(old);
          restored.length = 0;
          documents.delete(edit.songId);
          pushSong({songId: edit.songId, document: null});
          pushList();
          return Promise.resolve({
            ok: true,
            value: {id: edit.songId, revision: null},
          });
        }
        if (edit.type === 'content.undoDelete' && edit.area === 'song') {
          const song = deleted.pop();
          if (song) {
            documents.set(song.song.id, song);
            restored.push(song);
            pushSong({songId: song.song.id, document: song});
            pushList();
            return Promise.resolve({
              ok: true,
              value: {id: song.song.id, revision: song.revision},
            });
          }
        }
        if (edit.type === 'content.redoDelete' && edit.area === 'song') {
          const song = restored.pop();
          if (song) {
            documents.delete(song.song.id);
            deleted.push(song);
            pushSong({songId: song.song.id, document: null});
            pushList();
            return Promise.resolve({
              ok: true,
              value: {id: song.song.id, revision: null},
            });
          }
        }
        return Promise.resolve({
          ok: false,
          error: {reason: 'invalid', message: 'Unsupported gallery edit'},
        });
      },
    },
  };
  return {
    api,
    documents,
    list,
    pushList,
    pushSong,
    listListeners,
    songListeners,
  };
}
