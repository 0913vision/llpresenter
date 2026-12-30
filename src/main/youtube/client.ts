import {mainStall} from '../base/mainStall';
import {
  parseYoutubeCategory,
  type BroadcastDetails,
  type BroadcastSettings,
  type YoutubeLicense,
} from '@core/schema/youtube/youtube';
import {
  parseEditableContentDetails,
  parseYoutubeResponse,
  type YoutubeItem,
} from '@core/schema/youtube/youtubeResponse';
import type {OAuth} from './oauth';
import {YoutubeError, YoutubeQuotaError} from './failure';
import {thumbnailBytes} from './preferences';
import {
  broadcastChoices,
  recentStreamDates,
  recentStreamTitle,
} from '@core/youtube';
import {
  YOUTUBE_BROADCAST_PAGE_LIMIT,
  YOUTUBE_BROADCAST_PAGE_SIZE,
  type YoutubeBroadcastChoice,
  YOUTUBE_MINE_STREAM_LIMIT,
  YOUTUBE_RECENT_STREAM_LIMIT,
  type YoutubeState,
  type YoutubeThumbnail,
} from '@core/schema/youtube/youtubeIpc';

type YoutubeResponse = Extract<
  ReturnType<typeof parseYoutubeResponse>,
  {ok: true}
>['value'];

interface ReadResult<Value> {
  value: Value;
  broadcastId?: string;
}

interface CallOptions<Value> {
  query: Record<string, string>;
  body?: unknown;
  media?: YoutubeThumbnail;
  broadcastId: string;
  read: (response: YoutubeResponse) => ReadResult<Value>;
  /**
   * `ignored` for a reply the app does not read. thumbnails.set answers with
   * the thumbnail sizes, items without an id, which the item reply shape
   * refuses although the upload succeeded.
   */
  reply?: 'ignored';
}

interface ClientOptions {
  baseUrl: string;
  fetch: typeof fetch;
  oauth: Pick<OAuth, 'token'>;
  log: (entry: CallLog) => void;
  logInfo?: (message: string, fields: string) => void;
  onRequest?: (kind: string) => void;
  onQuotaExceeded?: () => void;
}

const API_ACTION = {
  GET: 'list',
  POST: 'insert',
  PUT: 'update',
  DELETE: 'delete',
} as const;
type ApiMethod = keyof typeof API_ACTION;
const QUOTA_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'rateLimitExceeded',
]);

interface CallLog {
  operation: string;
  broadcastId: string;
  outcome: 'success' | 'failed';
  reason?: string;
}

const MISSING_ITEM_ID = 'YouTube response did not contain an ID';
const MAX_ERROR_CODE_LENGTH = 64;

class MissingItemIdError extends YoutubeError {
  constructor() {
    super('응답 형식이 올바르지 않으므로 YouTube 응답을 읽을 수 없습니다.', {
      cause: new YoutubeError(MISSING_ITEM_ID),
    });
  }
}

/** Calls the YouTube Data API with refresh on an expired access token. */
export class YoutubeClient {
  constructor(private readonly options: ClientOptions) {}

  async channel(): Promise<YoutubeItem | undefined> {
    const result = await this.call('channels', 'GET', {
      read: readResponse,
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
        read: readResponse,
        query,
        broadcastId: '',
      });
      items.push(...(result.items ?? []));
      pageToken =
        items.length < YOUTUBE_MINE_STREAM_LIMIT
          ? (result.nextPageToken ?? '')
          : '';
    } while (pageToken);
    return items.slice(0, YOUTUBE_MINE_STREAM_LIMIT);
  }

  async recentStreams(knownIds: ReadonlySet<string>): Promise<{
    streams: YoutubeState['streams'];
    missing: number;
  }> {
    const broadcasts = await this.recentBroadcasts();
    const dates = [...recentStreamDates(broadcasts, knownIds)].slice(
      0,
      YOUTUBE_RECENT_STREAM_LIMIT,
    );
    if (dates.length === 0) return {streams: [], missing: 0};
    const result = await this.call('liveStreams', 'GET', {
      read: readResponse,
      query: {
        part: 'snippet,status,contentDetails',
        id: dates.map(([id]) => id).join(','),
        maxResults: String(dates.length),
      },
      broadcastId: '',
    });
    const ids = new Set(result.items?.map(item => item.id));
    const streams = dates.flatMap(([id, date]) => {
      return ids.has(id) ? [{id, title: recentStreamTitle(date)}] : [];
    });
    return {streams, missing: dates.length - streams.length};
  }

  private recentBroadcasts(): Promise<YoutubeItem[]> {
    return this.broadcastPages({mine: 'true', broadcastType: 'all'});
  }

  async selectableBroadcasts(): Promise<YoutubeBroadcastChoice[]> {
    const statuses = ['upcoming', 'active'] as const;
    return broadcastChoices(
      await Promise.all(
        statuses.map(async status => ({
          status,
          items: await this.broadcastPages({broadcastStatus: status}),
        })),
      ),
    );
  }

  private async broadcastPages(
    filters: Record<string, string>,
  ): Promise<YoutubeItem[]> {
    const items: YoutubeItem[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < YOUTUBE_BROADCAST_PAGE_LIMIT; page += 1) {
      const result = await this.call('liveBroadcasts', 'GET', {
        read: readResponse,
        query: {
          part: 'snippet,contentDetails,status',
          ...filters,
          maxResults: String(YOUTUBE_BROADCAST_PAGE_SIZE),
          ...(pageToken ? {pageToken} : {}),
        },
        broadcastId: '',
      });
      items.push(
        ...(result.items?.slice(0, YOUTUBE_BROADCAST_PAGE_SIZE) ?? []),
      );
      pageToken = result.nextPageToken;
      if (!pageToken) break;
    }
    return items;
  }

  /**
   * The categories a video can be given, named in Korean. The list is
   * YouTube's US list: it is the one YouTube Studio offers every channel, while
   * the Korean list leaves out 비영리/사회운동.
   */
  async categories(): Promise<Array<{id: string; title: string}>> {
    const result = await this.call('videoCategories', 'GET', {
      read: readResponse,
      query: {part: 'snippet', regionCode: 'US', hl: 'ko'},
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
      read: readResponse,
      query: {part: 'snippet,status', id},
      broadcastId: '',
    });
    return result.items?.find(item => item.id === id);
  }

  async streamIngestionValue(
    id: string,
    field: 'streamName' | 'ingestionAddress',
  ): Promise<string | undefined> {
    return this.call('liveStreams', 'GET', {
      query: {part: 'cdn', id},
      broadcastId: '',
      read: response => ({
        value: response.items?.find(item => item.id === id)?.cdn
          ?.ingestionInfo?.[field],
      }),
    });
  }

  async broadcast(id: string): Promise<YoutubeItem | undefined> {
    const result = await this.call('liveBroadcasts', 'GET', {
      read: readResponse,
      query: {part: 'snippet,status,contentDetails', id},
      broadcastId: id,
    });
    return result.items?.find(item => item.id === id);
  }

  async create(
    settings: BroadcastSettings,
    directStart = false,
  ): Promise<YoutubeItem> {
    return this.call('liveBroadcasts', 'POST', {
      read: readItem,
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
          closedCaptionsType: settings.captions,
          enableEmbed: settings.embed,
          ...(directStart ? {monitorStream: {enableMonitorStream: false}} : {}),
        },
      },
    });
  }

  async bind(id: string, streamId: string): Promise<YoutubeItem> {
    return this.call('liveBroadcasts/bind', 'POST', {
      read: readItem,
      query: {part: 'id,contentDetails', id, streamId},
      broadcastId: id,
    });
  }

  async setCategory(id: string, settings: BroadcastSettings): Promise<void> {
    await this.call('videos', 'PUT', {
      read: readItem,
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
      read: readResponse,
      query: {videoId: id, uploadType: 'media'},
      broadcastId: id,
      media,
      reply: 'ignored',
    });
  }

  async updateContentDetails(
    id: string,
    changes: Partial<Omit<BroadcastDetails, 'category' | 'madeForKids'>>,
  ): Promise<void> {
    const current = await this.broadcast(id);
    const parsed = parseEditableContentDetails(current?.contentDetails);
    if (!parsed.ok) {
      throw new YoutubeError('현재 방송의 설정을 불러올 수 없습니다.');
    }
    const {enableLowLatency, enableClosedCaptions, ...details} = parsed.value;
    const latency = changes.latency ?? details.latencyPreference;
    const captions = changes.captions ?? details.closedCaptionsType;
    if (
      latency === 'ultraLow' &&
      (captions === undefined
        ? enableClosedCaptions
        : captions !== 'closedCaptionsDisabled')
    ) {
      throw new YoutubeError(
        '매우 짧은 지연 시간에서는 자막을 사용할 수 없습니다.',
      );
    }
    await this.call('liveBroadcasts', 'PUT', {
      read: readItem,
      query: {part: 'contentDetails'},
      broadcastId: id,
      body: {
        id,
        contentDetails: {
          ...details,
          latencyPreference: latency,
          enableLowLatency:
            latency === undefined ? enableLowLatency : undefined,
          closedCaptionsType: captions,
          enableClosedCaptions:
            captions === undefined ? enableClosedCaptions : undefined,
          enableAutoStart: changes.autoStart ?? details.enableAutoStart,
          enableAutoStop: changes.autoStop ?? details.enableAutoStop,
          enableDvr: changes.dvr ?? details.enableDvr,
          enableEmbed: changes.embed ?? details.enableEmbed,
        },
      },
    });
  }

  async updateVideoCategory(id: string, categoryId: string): Promise<void> {
    const video = await this.video(id, 'snippet');
    const snippet = video.snippet;
    if (!snippet?.title) {
      throw new YoutubeError('현재 방송의 영상 정보를 불러올 수 없습니다.');
    }
    await this.call('videos', 'PUT', {
      read: readItem,
      query: {part: 'snippet'},
      broadcastId: id,
      body: {
        id,
        snippet: {
          title: snippet.title,
          description: snippet.description,
          tags: snippet.tags,
          defaultLanguage: snippet.defaultLanguage,
          defaultAudioLanguage: snippet.defaultAudioLanguage,
          categoryId,
        },
      },
    });
  }

  async updateMadeForKids(
    id: string,
    selfDeclaredMadeForKids: boolean,
  ): Promise<void> {
    await this.updateVideoStatus(id, {selfDeclaredMadeForKids});
  }

  async updateLicense(id: string, license: YoutubeLicense): Promise<void> {
    await this.updateVideoStatus(id, {license});
  }

  private async updateVideoStatus(
    id: string,
    changes: {license?: YoutubeLicense; selfDeclaredMadeForKids?: boolean},
  ): Promise<void> {
    const video = await this.video(id, 'status');
    const status = video.status;
    if (!status) {
      throw new YoutubeError('현재 방송의 영상 상태를 불러올 수 없습니다.');
    }
    const {license, selfDeclaredMadeForKids} = changes;
    if (
      (license === undefined || license === status.license) &&
      (selfDeclaredMadeForKids === undefined ||
        selfDeclaredMadeForKids === status.selfDeclaredMadeForKids)
    ) {
      const fields = Object.keys(changes).map(field =>
        field === 'license' ? `license=${license}` : field,
      );
      this.options.logInfo?.(
        'YouTube video status already as requested',
        fields.join(', '),
      );
      return;
    }
    await this.call('videos', 'PUT', {
      read: readItem,
      query: {part: 'status'},
      broadcastId: id,
      body: {
        id,
        status: {
          privacyStatus: status.privacyStatus,
          license: status.license,
          publishAt: status.publishAt,
          embeddable: status.embeddable,
          publicStatsViewable: status.publicStatsViewable,
          selfDeclaredMadeForKids: status.selfDeclaredMadeForKids,
          ...changes,
        },
      },
    });
  }

  private async video(
    id: string,
    part: 'snippet' | 'status',
  ): Promise<YoutubeItem> {
    const result = await this.call('videos', 'GET', {
      read: readResponse,
      query: {part, id},
      broadcastId: id,
    });
    const video = result.items?.find(item => item.id === id);
    if (!video) throw new YoutubeError('현재 방송의 영상을 찾을 수 없습니다.');
    return video;
  }

  async deleteBroadcast(id: string): Promise<void> {
    await this.call('liveBroadcasts', 'DELETE', {
      read: () => ({value: undefined}),
      query: {id},
      broadcastId: id,
      reply: 'ignored',
    });
  }

  async update(
    id: string,
    settings: Pick<BroadcastSettings, 'title' | 'description' | 'privacy'>,
  ): Promise<YoutubeItem> {
    const existing = await this.broadcast(id);
    if (!existing) {
      throw new YoutubeError('방송을 찾을 수 없습니다.');
    }
    return this.call('liveBroadcasts', 'PUT', {
      read: readItem,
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
    await this.call('liveBroadcasts', 'PUT', {
      read: readItem,
      query: {part: 'status'},
      broadcastId: id,
      body: {id, status: {privacyStatus: privacy}},
    });
  }

  async transition(
    id: string,
    status: 'testing' | 'live' | 'complete',
  ): Promise<YoutubeItem> {
    return this.call('liveBroadcasts/transition', 'POST', {
      read: readItem,
      query: {part: 'id,status', id, broadcastStatus: status},
      broadcastId: id,
    });
  }

  private async call<Value>(
    operation: string,
    method: ApiMethod,
    {query, body, broadcastId, media, read, reply}: CallOptions<Value>,
  ): Promise<Value> {
    const finish = mainStall.busy('youtube');
    const entry: CallLog = {operation, broadcastId, outcome: 'failed'};
    try {
      const url = new URL(operation, this.options.baseUrl);
      url.search = new URLSearchParams(query).toString();
      const content = media
        ? new Uint8Array(thumbnailBytes(media))
        : body === undefined
          ? undefined
          : JSON.stringify(body);
      const send = (token: string): Promise<Response> => {
        this.options.onRequest?.(apiKind(operation, method));
        return this.options.fetch(url, {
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
      };
      let response = await send(await this.options.oauth.token());
      if (response.status === 401) {
        response = await send(await this.options.oauth.token(true));
      }
      const input: unknown = await response.json().catch(() => null);
      const parsed = parseYoutubeResponse(input);
      if (!response.ok) {
        const errors = parsed.ok ? parsed.value.error?.errors : undefined;
        const reason = errors?.[0]?.reason;
        const quota =
          response.status === 403 &&
          errors?.some(
            ({reason}) => reason !== undefined && QUOTA_REASONS.has(reason),
          );
        const cause = httpFailureCause(response.status, errors);
        entry.reason = cause.message;
        if (quota) {
          this.options.onQuotaExceeded?.();
          throw new YoutubeQuotaError(koreanReason('quotaExceeded'), {cause});
        }
        throw new YoutubeError(koreanReason(reason), {cause});
      }
      if (!parsed.ok && reply !== 'ignored') {
        throw new YoutubeError(
          '응답 형식이 올바르지 않으므로 YouTube 응답을 읽을 수 없습니다.',
        );
      }
      const result = read(parsed.ok && reply !== 'ignored' ? parsed.value : {});
      entry.broadcastId ||= result.broadcastId ?? '';
      entry.outcome = 'success';
      return result.value;
    } catch (error) {
      if (error instanceof MissingItemIdError) entry.reason = MISSING_ITEM_ID;
      throw error;
    } finally {
      finish();
      this.options.log(entry);
    }
  }
}

function httpFailureCause(
  status: number,
  errors: NonNullable<YoutubeResponse['error']>['errors'],
): YoutubeError {
  const codes: string[] = [];
  for (const {reason, domain} of errors ?? []) {
    const reasonCode = logErrorCode(reason);
    if (!reasonCode) continue;
    const domainCode = logErrorCode(domain);
    codes.push(domainCode ? `${domainCode}: ${reasonCode}` : reasonCode);
  }
  const suffix = codes.length ? ` (${codes.join(', ')})` : '';
  return new YoutubeError(`HTTP ${status}${suffix}`);
}

function logErrorCode(value: string | undefined): string {
  return (value ?? '')
    .replace(/[^A-Za-z0-9_.]/g, '')
    .slice(0, MAX_ERROR_CODE_LENGTH);
}

function apiKind(operation: string, method: ApiMethod): string {
  const [action, resource] = operation.split('/').reverse();
  return resource === undefined
    ? `${operation}.${API_ACTION[method]}`
    : `${resource}.${action}`;
}

function readResponse(value: YoutubeResponse): ReadResult<YoutubeResponse> {
  return {value};
}

function readItem(response: YoutubeResponse): ReadResult<YoutubeItem> {
  const {id} = response;
  if (!id) throw new MissingItemIdError();
  return {value: {...response, id}, broadcastId: id};
}

function koreanReason(reason: string | undefined): string {
  switch (reason) {
    case 'quotaExceeded':
      return '요청 한도를 초과했으므로 YouTube 요청을 처리할 수 없습니다.';
    case 'forbidden':
    case 'insufficientPermissions':
      return 'YouTube에서 요청을 거부했습니다.';
    case 'liveStreamNotReady':
    case 'errorStreamInactive':
      return 'YouTube에 들어오는 방송 신호가 없으므로 방송 상태를 전환할 수 없습니다.';
    case 'invalidTransition':
      return '현재 방송 상태에서는 이 전환을 할 수 없습니다.';
    case 'MODIFICATION_NOT_ALLOWED':
    case 'modificationNotAllowed':
    case 'closedCaptionsTypeModificationNotAllowed':
    case 'enableClosedCaptionsModificationNotAllowed':
    case 'enableAutoStartModificationNotAllowed':
      return '현재 방송 상태에서는 이 설정을 변경할 수 없습니다.';
    case 'invalidClosedCaptionsType':
    case 'invalidLatencyPreferenceOptions':
      return '현재 지연 시간에서 사용할 수 없는 방송 설정입니다.';
    case 'invalidEmbedSetting':
      return '이 방송은 퍼가기를 허용할 수 없습니다.';
    case 'invalidCategoryId':
    case 'invalidCategory':
      return 'YouTube에서 선택한 카테고리를 사용할 수 없습니다.';
    case 'invalidTitle':
      return 'YouTube에서 방송 제목을 거부했습니다.';
    case 'invalidDescription':
      return 'YouTube에서 방송 설명을 거부했습니다.';
    case 'invalidPrivacyStatus':
    case 'forbiddenPrivacySetting':
      return 'YouTube에서 이 공개 범위로 변경할 수 없습니다.';
    case 'liveBroadcastNotFound':
    case 'videoNotFound':
      return 'YouTube에서 이 방송을 찾을 수 없습니다.';
    case undefined:
      return 'YouTube 요청을 처리할 수 없습니다.';
    default:
      return 'YouTube 요청을 처리할 수 없습니다.';
  }
}
