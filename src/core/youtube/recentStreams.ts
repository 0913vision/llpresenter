import {YOUTUBE_STREAM_TITLE_LIMIT} from '@core/schema/youtube/youtubeIpc';
import type {YoutubeItem} from '@core/schema/youtube/youtubeResponse';

const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
});
const AUTO_GENERATED_KEY = '자동 생성된 키';

/** Finds the latest broadcast date for each bound stream omitted from the catalog. */
export function recentStreamDates(
  broadcasts: readonly YoutubeItem[],
  knownIds: ReadonlySet<string>,
): Map<string, number> {
  const dates = new Map<string, number>();
  for (const {contentDetails, snippet} of broadcasts) {
    const id = contentDetails?.['boundStreamId'];
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      id.length > 256 ||
      id.includes(',') ||
      knownIds.has(id)
    ) {
      continue;
    }
    const scheduled = Date.parse(snippet?.scheduledStartTime ?? '');
    const actual = Date.parse(snippet?.actualStartTime ?? '');
    const date = Number.isFinite(scheduled)
      ? scheduled
      : Number.isFinite(actual)
        ? actual
        : -Infinity;
    dates.set(id, Math.max(dates.get(id) ?? -Infinity, date));
  }
  return new Map([...dates].sort((a, b) => b[1] - a[1]));
}

export function streamTitle(item: YoutubeItem): string {
  const name = item.snippet?.title?.trim() ?? '';
  return name.length === 0
    ? AUTO_GENERATED_KEY
    : name.slice(0, YOUTUBE_STREAM_TITLE_LIMIT);
}

export function recentStreamTitle(date: number): string {
  return Number.isFinite(date)
    ? `${AUTO_GENERATED_KEY} (${DATE_FORMAT.format(date)} 방송)`
    : AUTO_GENERATED_KEY;
}
