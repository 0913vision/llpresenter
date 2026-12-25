import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {createSongId} from '@core/schema/common/ids';
import {SONG_SCHEMA_VERSION, songPartsOf} from '@core/schema/songs/song';
import {
  parseSongDocument,
  type SongChange,
  type LibrarySong,
  type SongDocument,
} from '@core/schema/services/contentDocuments';
import {
  parseSettingsDocument,
  type SettingsDocument,
  type SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import {lyricsSlide} from '@fixtures/core/slides';
import {screensDocument} from '@fixtures/core/screenDocuments';
import {themesDocument} from '@fixtures/core/themeOutput';
import type {LabelColorPreview} from '@core/schema/services/labelColorPreview';
import {defaultPreferences} from '@core/schema/app/preferences';

/** An invented song. */
export function editorSong(
  number: number,
  access: 'editable' | 'readOnly' = 'editable',
): SongDocument {
  const parsed = parseSongDocument({
    song: {
      format: 'llsong',
      schemaVersion: 1,
      id: createSongId(
        `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
      ),
      title: `새 노래 ${number}`,
      slides: [
        lyricsSlide(1, '새 아침을 노래해요\n함께 걸어요', {label: '1절'}),
        lyricsSlide(3, '빛을 따라가요', {label: '후렴'}),
      ],
    },
    revision: 1,
    access,
  });
  if (!parsed.ok || parsed.value === null) {
    throw new Error('Invalid editor song fixture');
  }
  return parsed.value;
}

function labelsDocument(document: unknown) {
  const parsed = parseSettingsDocument(document);
  if (!parsed.ok || parsed.value.name !== 'labels') {
    throw new Error('Invalid editor labels fixture');
  }
  return parsed.value;
}

/** Main's checked revision and push ordering, without disk or output commands. */
export function editorFixture() {
  const first = editorSong(1);
  const second = editorSong(2);
  const documents = new Map(
    [first, second].map(document => [document.song.id, document]),
  );
  const songs = new Set<(change: SongChange) => void>();
  const lists = new Set<(entries: readonly LibrarySong[]) => void>();
  const settings = new Set<(document: SettingsDocument) => void>();
  const colorPreviews = new Set<(preview: LabelColorPreview | null) => void>();
  const edits: ContentEdit[] = [];
  const labelEdits: SettingsEdit[] = [];
  let labels = labelsDocument({
    name: 'labels',
    value: {
      format: 'llsettings.labels',
      schemaVersion: 1,
      labels: [
        {name: '1절', color: '#5FB8C2', key: null},
        {name: '후렴', color: '#D68F5F', key: 'KeyC'},
      ],
    },
    revision: 1,
    access: 'editable',
  });
  const deletedLabels: Array<typeof labels> = [];
  const restoredLabels: Array<typeof labels> = [];
  const refuse = (
    reason: 'not-found' | 'stale' | 'read-only' | 'invalid' | 'duplicate-title',
  ): EditResult => ({ok: false, error: {reason, message: 'Fixture refusal'}});
  const libraryRows = (): readonly LibrarySong[] =>
    [...documents.values()].map(({song, access}) => ({
      id: song.id,
      title: song.title,
      slideCount: song.slides.length,
      access,
      usedBy: [],
    }));
  const pushList = (entries: readonly LibrarySong[] = libraryRows()): void => {
    for (const listener of lists) listener(entries);
  };
  const pushSong = (document: NonNullable<SongChange['document']>): void => {
    documents.set(document.song.id, document);
    for (const listener of songs) {
      listener({songId: document.song.id, document});
    }
    pushList();
  };
  const api = mockLlpApi({
    songs: {
      list: () => Promise.resolve(libraryRows()),
      get: id =>
        Promise.resolve(
          [...documents.values()].find(document => document.song.id === id) ??
            null,
        ),
      subscribe: listener => {
        songs.add(listener);
        return () => {
          songs.delete(listener);
        };
      },
      subscribeList: listener => {
        lists.add(listener);
        return () => {
          lists.delete(listener);
        };
      },
    },
    content: {
      edit: async edit => {
        await Promise.resolve();
        edits.push(edit);
        if (edit.type === 'saves.retry') {
          return {ok: true, value: {id: 'saves', revision: null}};
        }
        if (
          edit.type === 'song.saveAs' ||
          (edit.type === 'song.import' && edit.target.kind === 'new')
        ) {
          const source = edit.type === 'song.saveAs' ? edit.song : edit.draft;
          const title = source.title.trim().normalize('NFC');
          if (
            [...documents.values()].some(
              document => document.song.title.trim().normalize('NFC') === title,
            )
          ) {
            return refuse('duplicate-title');
          }
          const id = createSongId(
            `00000000-0000-4000-8000-${String(900 + documents.size)}`.padEnd(
              36,
              '0',
            ),
          );
          const saved = parseSongDocument({
            song: {
              format: 'llsong',
              schemaVersion: SONG_SCHEMA_VERSION,
              ...source,
              ...(!source.score && edit.type === 'song.import'
                ? songPartsOf(source.slides, title)
                : {}),
              title,
              id,
            },
            revision: 1,
            access: 'editable',
          });
          if (!saved.ok || saved.value === null) return refuse('invalid');
          pushSong(saved.value);
          return {ok: true, value: {id, revision: 1}};
        }
        if (edit.type !== 'song.update') return refuse('invalid');
        const current = documents.get(edit.song.id);
        if (current === undefined) return refuse('not-found');
        if (current.revision !== edit.baseRevision) return refuse('stale');
        if (current.access === 'readOnly') return refuse('read-only');
        if (
          [...documents.values()].some(
            document =>
              document.song.id !== edit.song.id &&
              document.song.title.trim().normalize('NFC') ===
                edit.song.title.trim().normalize('NFC'),
          )
        ) {
          return refuse('duplicate-title');
        }
        const parsed = parseSongDocument({
          ...current,
          song: edit.song,
          revision: current.revision + 1,
        });
        if (!parsed.ok || parsed.value === null) return refuse('invalid');
        pushSong(parsed.value);
        return {
          ok: true,
          value: {id: edit.song.id, revision: parsed.value.revision},
        };
      },
    },
    settings: {
      previewLabelColor: ({name, color}) => {
        for (const listener of colorPreviews) {
          listener(color === null ? null : {name, color});
        }
        return Promise.resolve(true);
      },
      subscribeLabelColorPreview: listener => {
        colorPreviews.add(listener);
        return () => {
          colorPreviews.delete(listener);
        };
      },
      get: request =>
        Promise.resolve(
          request.name === 'themes'
            ? themesDocument()
            : request.name === 'screens'
              ? screensDocument()
              : request.name === 'preferences'
                ? {
                    name: 'preferences',
                    revision: 1,
                    access: 'editable',
                    value: defaultPreferences,
                  }
                : labels,
        ),
      subscribe: listener => {
        settings.add(listener);
        return () => {
          settings.delete(listener);
        };
      },
      edit: async edit => {
        await Promise.resolve();
        labelEdits.push(edit);
        if (
          (edit.type === 'settings.undoDelete' ||
            edit.type === 'settings.redoDelete') &&
          edit.area === 'labels'
        ) {
          const from =
            edit.type === 'settings.undoDelete'
              ? deletedLabels
              : restoredLabels;
          const to =
            edit.type === 'settings.undoDelete'
              ? restoredLabels
              : deletedLabels;
          const previous = from.pop();
          if (!previous) return refuse('not-found');
          to.push(labels);
          labels = labelsDocument({...previous, revision: labels.revision + 1});
          for (const listener of settings) listener(labels);
          return {ok: true, value: {id: 'labels', revision: labels.revision}};
        }
        if (edit.name !== 'labels') return refuse('invalid');
        if (edit.baseRevision !== labels.revision) return refuse('stale');
        const value =
          edit.type === 'settings.update'
            ? edit.value
            : {
                ...labels.value,
                labels: labels.value.labels.map(label =>
                  label.name === edit.from ? {...label, name: edit.to} : label,
                ),
              };
        if (
          edit.type === 'settings.update' &&
          value.labels.length < labels.value.labels.length
        ) {
          deletedLabels.push(labels);
          restoredLabels.length = 0;
        }
        labels = labelsDocument({
          ...labels,
          value,
          revision: labels.revision + 1,
        });
        for (const listener of settings) listener(labels);
        if (edit.type === 'labels.rename') {
          for (const document of documents.values()) {
            if (
              !document.song.slides.some(slide => slide.label === edit.from)
            ) {
              continue;
            }
            const parsed = parseSongDocument({
              ...document,
              song: {
                ...document.song,
                slides: document.song.slides.map(slide =>
                  slide.label === edit.from
                    ? {...slide, label: edit.to}
                    : slide,
                ),
              },
              revision: document.revision + 1,
            });
            if (parsed.ok && parsed.value !== null) pushSong(parsed.value);
          }
        }
        return {ok: true, value: {id: 'labels', revision: labels.revision}};
      },
    },
  });
  return {
    api,
    first,
    second,
    documents,
    edits,
    labelEdits,
    pushSong,
    pushList,
    pushSettings: (document: SettingsDocument): void => {
      for (const listener of settings) listener(document);
    },
    removeSong: (id: SongDocument['song']['id']): void => {
      documents.delete(id);
      for (const listener of songs) listener({songId: id, document: null});
    },
    labels: () => labels,
    listenerCount: () =>
      songs.size + lists.size + settings.size + colorPreviews.size,
  };
}
