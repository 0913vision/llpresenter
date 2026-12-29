import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';

export interface PreparedYoutubePage {
  readonly state?: YoutubeState | undefined;
  readonly categories?: YoutubeState['categories'];
  readonly reason?: string | undefined;
}

export async function prepareYoutubePage(): Promise<PreparedYoutubePage> {
  const api = window.llp?.youtube;
  try {
    const state = await api?.state();
    if (!api || !state?.signedIn || !navigator.onLine) return {state};
    const [streams, categories] = await Promise.allSettled([
      api.command({kind: 'listStreams'}),
      api.command({kind: 'listCategories'}),
    ]);
    if (streams.status === 'rejected') {
      logFailure(window.llp, 'Could not load YouTube streams', streams.reason);
    }
    if (categories.status === 'rejected') {
      logFailure(
        window.llp,
        'Could not load YouTube categories',
        categories.reason,
      );
    }
    return {
      state: streams.status === 'fulfilled' ? streams.value.state : state,
      categories:
        categories.status === 'fulfilled' && categories.value.ok
          ? categories.value.state.categories
          : undefined,
      reason:
        streams.status === 'fulfilled'
          ? streams.value.reason
          : 'YouTube 스트림을 불러올 수 없습니다.',
    };
  } catch (cause) {
    logFailure(window.llp, 'Could not load YouTube settings', cause);
    return {reason: 'YouTube 상태를 불러올 수 없습니다.'};
  }
}
