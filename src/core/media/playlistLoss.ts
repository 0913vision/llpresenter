import {
  PLAYLIST_NOTICE_LIMIT,
  type AppProblemOf,
} from '@core/schema/app/appProblem';
import type {MediaId} from '@core/schema/common/ids';
import type {MediaList} from '@core/schema/media/mediaList';

type Loss = AppProblemOf<'playlist-files-missing'>;

/** Counts lost playlist places in play order, before the scan removes them. */
export function playlistLoss(
  before: MediaList,
  retired: ReadonlySet<MediaId>,
  revision: number,
): Loss | null {
  const names = new Map(before.items.map(item => [item.id, item.name]));
  const playlists: Loss['playlists'] = [];
  let total = 0;
  for (const playlist of [...before.playlists, ...before.audioPlaylists]) {
    let first: string | undefined;
    let count = 0;
    for (const id of playlist.items) {
      if (!retired.has(id)) continue;
      first ??= names.get(id);
      count++;
    }
    if (first === undefined) continue;
    total++;
    if (playlists.length < PLAYLIST_NOTICE_LIMIT) {
      playlists.push({name: playlist.name, first, count});
    }
  }
  return total === 0
    ? null
    : {kind: 'playlist-files-missing', playlists, total, revision};
}
