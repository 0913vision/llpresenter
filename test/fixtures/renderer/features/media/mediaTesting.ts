import {vi} from 'vitest';
import {screen} from '@testing-library/react';
import type {LlpApi} from '@contracts/ipc/api';
import {
  createAudioPlaylistId,
  createMediaId,
  createMediaPlaylistId,
  type MediaId,
} from '@core/schema/common/ids';
import type {
  MediaDocument,
  MediaEdit,
  MediaEditResult,
  MediaImportProgress,
  MediaImportRequest,
  MediaImportResult,
} from '@core/schema/media/mediaEdit';
import type {MissingMedia} from '@core/schema/media/mediaFiles';
import type {
  AudioPlaylist,
  MediaItem,
  MediaPlaylist,
} from '@core/schema/media/mediaList';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';

export function mediaBinToggle(): HTMLElement {
  return (
    screen.queryByRole('button', {name: '미디어 접기'}) ??
    screen.getByRole('button', {name: '미디어 펼치기'})
  );
}

export function mediaId(index: number): MediaId {
  return createMediaId(
    `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  );
}

export function mediaItem(
  index: number,
  item: Partial<MediaItem> = {},
): MediaItem {
  return {
    id: mediaId(index),
    name: `Invented ${index}`,
    kind: 'video',
    file: `invented-${index}.mp4`,
    size: 1024,
    duration: 30,
    ...item,
  };
}

export function playlistId(index: number) {
  return createMediaPlaylistId(
    `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}`,
  );
}

export function audioPlaylistId(index: number) {
  return createAudioPlaylistId(
    `00000000-0000-4000-8000-${String(950 + index).padStart(12, '0')}`,
  );
}

export function mediaDocument(
  items: readonly MediaItem[],
  revision = 1,
  lists: {
    readonly playlists?: readonly MediaPlaylist[];
    readonly audioPlaylists?: readonly AudioPlaylist[];
  } = {},
): MediaDocument {
  return {
    name: 'media',
    revision,
    access: 'editable',
    value: {
      format: 'llmedia',
      schemaVersion: 1,
      items,
      playlists: lists.playlists ?? [],
      audioPlaylists: lists.audioPlaylists ?? [],
    },
  };
}

/** A media API whose answers a test sets and whose pushes it sends. */
export function mediaFixture(document = mediaDocument([])) {
  const listeners = {
    document: new Set<(document: MediaDocument) => void>(),
    imports: new Set<(progress: MediaImportProgress) => void>(),
    missing: new Set<(missing: MissingMedia) => void>(),
  };
  const follow =
    <T>(set: Set<(value: T) => void>) =>
    (listener: (value: T) => void) => {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    };
  const edit = vi.fn<(edit: MediaEdit) => Promise<MediaEditResult>>(() =>
    Promise.resolve({ok: true, value: null}),
  );
  const importFiles = vi.fn<
    (request: MediaImportRequest) => Promise<MediaImportResult>
  >(() => Promise.resolve({ok: true, value: []}));
  const pathForFile = vi.fn<LlpApi['media']['pathForFile']>(() => '');
  const missing = vi.fn<() => Promise<MissingMedia>>(() => Promise.resolve([]));
  const write = vi.fn<LlpApi['log']['write']>();
  const send = vi.fn<LlpApi['live']['send']>();
  const api = mockLlpApi({
    media: {
      get: () => Promise.resolve(document),
      edit,
      import: importFiles,
      pathForFile,
      subscribe: follow(listeners.document),
      subscribeImports: follow(listeners.imports),
      missing,
      subscribeMissing: follow(listeners.missing),
    },
    log: {write},
    live: {send},
  });
  return {
    api,
    edit,
    importFiles,
    pathForFile,
    missing,
    write,
    send,
    listeners,
    pushDocument: (next: MediaDocument) => {
      for (const listener of listeners.document) listener(next);
    },
    pushProgress: (progress: MediaImportProgress) => {
      for (const listener of listeners.imports) listener(progress);
    },
    pushMissing: (missing: MissingMedia) => {
      for (const listener of listeners.missing) listener(missing);
    },
  };
}

export function mediaTransfer() {
  const data = new Map<string, string>();
  return {
    get types() {
      return [...data.keys()];
    },
    getData: (type: string) => data.get(type) ?? '',
    setData: (type: string, value: string) => {
      data.set(type, value);
    },
    effectAllowed: 'none' as const,
    dropEffect: 'none',
  };
}
