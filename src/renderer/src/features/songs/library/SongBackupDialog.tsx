import {useEffect, useState, type JSX} from 'react';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import type {Song} from '@core/schema/songs/song';
import {songWords} from '@core/songs';
import {songTiles} from '@core/slides';
import {useLabelColors} from '@renderer/features/labels/labels';
import {BackupDialog} from '@renderer/platform/BackupDialog';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {settle} from '@renderer/platform/settle';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {SlidePreviewGrid} from '../import/SlidePreviewGrid';
import type {LibraryApi} from './useLibrary';

async function list(api: LibraryApi, songId: LibrarySong['id']) {
  const result = await settle(window.llp, 'Could not list song versions', () =>
    api.library.versions({kind: 'list', songId}),
  );
  return result?.kind === 'list' ? result.versions : undefined;
}

export function useBackupReason(
  api: LibraryApi,
  song: LibrarySong | undefined,
) {
  const id = song?.access === 'readOnly' ? song.id : undefined;
  const [available, setAvailable] = useState<LibrarySong>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    list(api, id)
      .then(rows => {
        if (active) setAvailable(rows?.length ? song : undefined);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [api, id, song]);
  return id && available !== song ? NEWER_FILE_REASON : undefined;
}

export function SongBackupDialog({
  api,
  song,
  busy,
  onClose,
  onOpen,
  onProblem,
}: {
  readonly api: LibraryApi;
  readonly song: Pick<LibrarySong, 'id' | 'title' | 'score'>;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onOpen: (song: Song, time: number) => void;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const colors = useLabelColors();
  return (
    <BackupDialog
      openLabel="사본으로 열기"
      name={song.title}
      busy={busy}
      onClose={onClose}
      failed={() => {
        onProblem(
          warningNotice(
            'song-versions',
            `${songWords(song.score).object} 열 수 없습니다.`,
          ),
        );
        onClose();
      }}
      list={() => list(api, song.id)}
      read={async key => {
        const result = await settle(
          window.llp,
          'Could not read a song version',
          () => api.library.versions({kind: 'read', songId: song.id, key}),
        );
        return result?.kind === 'read' ? result.song : undefined;
      }}
      count={count => `슬라이드 ${count}장`}
      preview={(data, version) => (
        <SlidePreviewGrid
          key={version.key}
          tiles={songTiles(data, colors)}
          numberOf={index => index + 1}
        />
      )}
      onOpen={(data, version) => onOpen(data, version.time)}
    />
  );
}
