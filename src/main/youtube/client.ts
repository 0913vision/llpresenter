import {
  parseYoutubeCategory,
  type BroadcastSettings,
} from '@core/schema/youtube/youtube';
import {
  parseYoutubeResponse,
  type YoutubeItem,
} from '@core/schema/youtube/youtubeResponse';
import type {OAuth} from './oauth';
import type {YoutubeThumbnail} from '@core/schema/youtube/youtubeIpc';
import {thumbnailBytes} from './preferences';

interface CallOptions {
  query: Record<string, string>;
  body?: unknown;
  media?: YoutubeThumbnail;
  broadcastId: string;
}

interface ClientOptions {
  baseUrl: string;
  fetch: typeof fetch;
  oauth: Pick<OAuth, 'token'>;
  log: (operation: string, broadcastId: string, outcome: string) => void;
}

/** Calls the YouTube Data API with refresh on an expired access token. */
export class YoutubeClient {
  constructor(private readonly options: ClientOptions) {}

  async channel(): Promise<YoutubeItem | undefined> {
    const result = await this.call('channels', 'GET', {
      query: {part: 'snippet', mine: 'true'},
      broadcastId: '',
    });
    return result.items?.[0];
  }

  async streams(): Promise<YoutubeItem[]> {
    const items: YoutubeItem[] = [];
    let pageToken = '';
    do {
      const query: Record<string, string> = {
        part: 'snippet,status',
        mine: 'true',
        maxResults: '50',
      };
      if (pageToken) query['pageToken'] = pageToken;
      const result = await this.call('liveStreams', 'GET', {
        query,
        broadcastId: '',
      });
      items.push(...(result.items ?? []));
      pageToken = items.length < 500 ? (result.nextPageToken ?? '') : '';
    } while (pageToken);
    return items.slice(0, 500);
  }

  async categories(): Promise<Array<{id: string; title: string}>> {
    const result = await this.call('videoCategories', 'GET', {
      query: {part: 'snippet', regionCode: 'KR', hl: 'ko'},
      broadcastId: '',
    });
    return (result.items ?? [])
      .flatMap(item => {
        const title = item.snippet?.title?.trim();
        if (
          !item.snippet?.assignable ||
          !title ||
          !parseYoutubeCategory(item.id).ok
        ) {
          return [];
        }
        return [{id: item.id, title: title.slice(0, 256)}];
      })
      .slice(0, 100);
  }

  async stream(id: string): Promise<YoutubeItem | undefined> {
    const result = await this.call('liveStreams', 'GET', {
      query: {part: 'snippet,status', id},
      broadcastId: '',
    });
    return result.items?.find(item => item.id === id);
  }

  async broadcast(id: string): Promise<YoutubeItem | undefined> {
    const result = await this.call('liveBroadcasts', 'GET', {
      query: {part: 'snippet,status,contentDetails', id},
      broadcastId: id,
    });
    return result.items?.find(item => item.id === id);
  }

  async create(
    settings: BroadcastSettings,
    directStart = false,
  ): Promise<YoutubeItem> {
    return this.itemCall('liveBroadcasts', 'POST', {
      query: {part: 'snippet,status,contentDetails'},
      broadcastId: '',
      body: {
        snippet: {
          title: settings.title,
          description: settings.description,
          scheduledStartTime: settings.scheduleTime,
        },
        status: {
          privacyStatus: settings.privacy,
          selfDeclaredMadeForKids: settings.madeForKids,
        },
        contentDetails: {
          latencyPreference: settings.latency,
          enableAutoStart: settings.autoStart,
          enableAutoStop: settings.autoStop,
          enableDvr: settings.dvr,
          ...(directStart ? {monitorStream: {enableMonitorStream: false}} : {}),
        },
      },
    });
  }

  async bind(id: string, streamId: string): Promise<YoutubeItem> {
    return this.itemCall('liveBroadcasts/bind', 'POST', {
      query: {part: 'id,contentDetails', id, streamId},
      broadcastId: id,
    });
  }

  async setCategory(id: string, settings: BroadcastSettings): Promise<void> {
    await this.itemCall('videos', 'PUT', {
      query: {part: 'snippet'},
      broadcastId: id,
      body: {
        id,
        snippet: {
          title: settings.title,
          description: settings.description,
          categoryId: settings.category,
        },
      },
    });
  }

  async setThumbnail(id: string, media: YoutubeThumbnail): Promise<void> {
    await this.call('/upload/youtube/v3/thumbnails/set', 'POST', {
      query: {videoId: id, uploadType: 'media'},
      broadcastId: id,
      media,
    });
  }

  async update(
    id: string,
    settings: Pick<BroadcastSettings, 'title' | 'description' | 'privacy'>,
  ): Promise<YoutubeItem> {
    const existing = await this.broadcast(id);
    if (!existing) throw new Error('방송을 찾을 수 없습니다.');
    return this.itemCall('liveBroadcasts', 'PUT', {
      query: {part: 'snippet,status'},
      broadcastId: id,
      body: {
        id,
        snippet: {
          ...existing.snippet,
          title: settings.title,
          description: settings.description,
        },
        status: {privacyStatus: settings.privacy},
      },
    });
  }

  async updatePrivacy(
    id: string,
    privacy: BroadcastSettings['privacy'],
  ): Promise<void> {
    await this.itemCall('liveBroadcasts', 'PUT', {
      query: {part: 'status'},
      broadcastId: id,
      body: {id, status: {privacyStatus: privacy}},
    });
  }

  async transition(
    id: string,
    status: 'testing' | 'live' | 'complete',
  ): Promise<YoutubeItem> {
    return this.itemCall('liveBroadcasts/transition', 'POST', {
      query: {part: 'id,status', id, broadcastStatus: status},
      broadcastId: id,
    });
  }

  private async itemCall(
    operation: string,
    method: string,
    options: CallOptions,
  ): Promise<YoutubeItem> {
    const value = await this.call(operation, method, options);
    if (!value.id) throw new Error('YouTube 응답이 올바르지 않습니다.');
    return {...value, id: value.id};
  }

  private async call(
    operation: string,
    method: string,
    {query, body, broadcastId, media}: CallOptions,
  ) {
    let outcome = 'failed';
    try {
      const url = new URL(operation, this.options.baseUrl);
      url.search = new URLSearchParams(query).toString();
      const content = media
        ? new Uint8Array(thumbnailBytes(media))
        : body === undefined
          ? undefined
          : JSON.stringify(body);
      const send = async (token: string): Promise<Response> =>
        this.options.fetch(url, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(content === undefined
              ? {}
              : {'content-type': media?.mime ?? 'application/json'}),
          },
          ...(content === undefined ? {} : {body: content}),
          signal: AbortSignal.timeout(15000),
        });
      let response = await send(await this.options.oauth.token());
      if (response.status === 401) {
        response = await send(await this.options.oauth.token(true));
      }
      const input: unknown = await response.json().catch(() => null);
      const parsed = parseYoutubeResponse(input);
      if (!response.ok) {
        throw new Error(
          koreanReason(
            parsed.ok ? parsed.value.error?.errors?.[0]?.reason : undefined,
          ),
        );
      }
      if (!parsed.ok) throw new Error('YouTube 응답이 올바르지 않습니다.');
      const result = parsed.value;
      outcome = 'success';
      return result;
    } finally {
      this.options.log(operation, broadcastId, outcome);
    }
  }
}

function koreanReason(reason: string | undefined): string {
  switch (reason) {
    case 'quotaExceeded':
      return 'YouTube 요청 할당량을 초과했습니다.';
    case 'forbidden':
    case 'insufficientPermissions':
      return 'YouTube에서 요청 권한을 거부했습니다.';
    case 'liveStreamNotReady':
    case 'errorStreamInactive':
      return 'OBS에서 방송 신호를 보내고 있지 않습니다.';
    case 'invalidTransition':
      return '현재 방송 상태에서 전환할 수 없습니다.';
    case undefined:
      return 'YouTube 요청에 실패했습니다.';
    default:
      return 'YouTube 요청에 실패했습니다.';
  }
}
