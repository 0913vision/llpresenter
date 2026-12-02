import {YOUTUBE_STREAM_TITLE_LIMIT} from '@core/schema/youtube/youtubeIpc';
import type {YoutubeItem} from '@core/schema/youtube/youtubeResponse';

const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
});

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

export function streamTitle(item: YoutubeItem, date = -Infinity): string {
  const name = item.snippet?.title?.trim() ?? '';
  const title = name.length === 0 ? '자동 생성된 키' : name;
  const suffix = Number.isFinite(date)
    ? ` (${DATE_FORMAT.format(date)} 방송)`
    : '';
  return title.slice(0, YOUTUBE_STREAM_TITLE_LIMIT - suffix.length) + suffix;
}
