import {logFailure} from '@renderer/platform/logFailure';
import {useEffect, useEffectEvent} from 'react';
import {refreshLibrarySong} from '@renderer/session/show/showLibrary';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useShow} from '@renderer/session/show/showStore';
import {SONG_LOAD_FAILED} from '@renderer/features/songs/library/readLibrarySong';

/** Refreshes the single retained library projection and releases all feeds. */
export function useLibrarySongSync(onProblem: (notice: Notice) => void): void {
  const songId = useShow(view => view.librarySong?.songId);
  const report = useEffectEvent(onProblem);
  useEffect(() => {
    const api = window.llp;
    if (!api || !songId) return undefined;
    let active = true;
    let version = 0;
    const refresh = async (): Promise<void> => {
      const request = ++version;
      try {
        const song = await api.library.showSong({songId});
        if (active && request === version) refreshLibrarySong(songId, song);
      } catch (cause) {
        logFailure(api, 'Could not refresh the open library song', cause);
        if (active && request === version) {
          report(warningNotice('library-song:refresh', SONG_LOAD_FAILED));
        }
      }
    };
    const reload = (): void => {
      if (!active) return;
      refresh().catch((cause: unknown) =>
        console.error('Library song refresh callback failed:', cause),
      );
    };
    const stops = [
      api.songs.subscribe(change => {
        if (!change.conflict && change.songId === songId) reload();
      }),
      api.settings.subscribe(document => {
        if (document.name === 'labels') reload();
      }),
      api.media.subscribe(reload),
    ];
    reload();
    return () => {
      active = false;
      version++;
      for (const stop of stops) stop();
    };
  }, [songId]);
}
