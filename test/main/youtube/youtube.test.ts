import {createServer, type Server} from 'node:http';
import {once} from 'node:events';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  OAuth,
  type CredentialStore,
  type OAuthCredentials,
} from '@main/youtube/oauth';
import {YoutubeClient} from '@main/youtube/client';
import {YoutubeController} from '@main/youtube/controller';
import type {
  SavedYoutubeBroadcast,
  YoutubePreferences,
} from '@core/schema/youtube/youtubeIpc';
import {
  DEFAULT_BROADCAST_DETAILS,
  type BroadcastSettings,
} from '@core/schema/youtube/youtube';
import type {YoutubePersistence} from '@main/youtube/persistence';

const CREATE_SETTINGS: BroadcastSettings = {
  ...DEFAULT_BROADCAST_DETAILS,
  title: 'Title',
  description: '',
  privacy: 'public',
  scheduleTime: '2026-11-29T01:00:00Z',
};

let server: Server | undefined;
afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server?.close(error => (error ? reject(error) : resolve())),
    );
  }
  server = undefined;
});

function clientWithResponse(response: Response) {
  const log = vi.fn();
  const client = new YoutubeClient({
    baseUrl: 'https://example.test/',
    fetch: vi.fn<typeof fetch>().mockResolvedValueOnce(response),
    oauth: {token: vi.fn().mockResolvedValue('token')},
    log,
  });
  return {client, log};
}

describe('YouTube account and broadcast', () => {
  it('requests CDN data by the selected ID only for ingestion value reads', async () => {
    const streamId = 'recent-stream';
    const server = 'rtmp://example.test/live2';
    const requests: URL[] = [];
    const client = new YoutubeClient({
      baseUrl: 'https://example.test/',
      fetch: async url => {
        if (!(url instanceof URL)) throw new Error('Expected a YouTube URL');
        requests.push(url);
        if (url.pathname === '/liveBroadcasts') {
          return Response.json({
            items: [{id: 'past', contentDetails: {boundStreamId: streamId}}],
          });
        }
        if (url.searchParams.get('part') === 'cdn') {
          return Response.json({
            items: [
              {id: 'other', cdn: {ingestionInfo: {ingestionAddress: 'other'}}},
              {id: streamId, cdn: {ingestionInfo: {ingestionAddress: server}}},
            ],
          });
        }
        return Response.json({items: [{id: streamId}]});
      },
      oauth: {token: vi.fn().mockResolvedValue('token')},
      log: vi.fn(),
    });
    await client.streams();
    await client.stream(streamId);
    await client.recentStreams(new Set());
    expect(
      requests.every(url => !url.searchParams.get('part')?.includes('cdn')),
    ).toBe(true);

    await expect(
      client.streamIngestionValue(streamId, 'ingestionAddress'),
    ).resolves.toBe(server);
    expect(requests.at(-1)?.pathname).toBe('/liveStreams');
    expect(Object.fromEntries(requests.at(-1)?.searchParams ?? [])).toEqual({
      part: 'cdn',
      id: streamId,
    });
    await expect(
      client.streamIngestionValue(streamId, 'streamName'),
    ).resolves.toBeUndefined();
  });

  it('accepts the thumbnail reply, which lists sizes without an id', async () => {
    const {client, log} = clientWithResponse(
      new Response(
        JSON.stringify({
          kind: 'youtube#thumbnailSetResponse',
          items: [
            {
              default: {
                url: 'https://i.ytimg.com/vi/x/default.jpg',
                width: 120,
              },
            },
          ],
        }),
        {status: 200},
      ),
    );
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');
    await expect(
      client.setThumbnail('broadcast', {
        name: 'cover.jpg',
        mime: 'image/jpeg',
        data: jpeg,
      }),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: '/upload/youtube/v3/thumbnails/set',
        outcome: 'success',
      }),
    );
  });
  it('stops at ten broadcast pages and requests the newest ten distinct streams', async () => {
    const requests: URL[] = [];
    const client = new YoutubeClient({
      baseUrl: 'https://example.test/',
      fetch: async url => {
        if (!(url instanceof URL)) throw new Error('Expected a YouTube URL');
        requests.push(url);
        if (url.pathname === '/liveStreams') {
          const ids = url.searchParams.get('id')?.split(',') ?? [];
          return Response.json({items: ids.map(id => ({id})).reverse()});
        }
        const page = Number(url.searchParams.get('pageToken') ?? '0');
        return Response.json({
          nextPageToken: String(page + 1),
          items: [0, 1].map(offset => {
            const day = 2 * page + offset + 1;
            return {
              id: `broadcast-${day}`,
              contentDetails: {boundStreamId: `stream-${day}`},
              snippet: {
                scheduledStartTime: new Date(
                  Date.UTC(2026, 10, day),
                ).toISOString(),
              },
            };
          }),
        });
      },
      oauth: {token: vi.fn().mockResolvedValue('token')},
      log: vi.fn(),
    });
    const newest = Array.from(
      {length: 10},
      (_, index) => `stream-${20 - index}`,
    );
    const {streams, missing} = await client.recentStreams(new Set());
    expect(streams.map(({id}) => id)).toEqual(newest);
    expect(missing).toBe(0);
    const broadcasts = requests.filter(
      url => url.pathname === '/liveBroadcasts',
    );
    expect(broadcasts.map(url => url.searchParams.get('pageToken'))).toEqual([
      null,
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
    expect(
      broadcasts.every(url => url.searchParams.get('maxResults') === '50'),
    ).toBe(true);
    const lookups = requests.filter(url => url.pathname === '/liveStreams');
    expect(lookups.map(url => url.searchParams.get('id'))).toEqual([
      newest.join(','),
    ]);
  });

  it('logs the returned broadcast ID and success once on creation', async () => {
    const {client, log} = clientWithResponse(Response.json({id: 'broadcast'}));
    await expect(client.create(CREATE_SETTINGS)).resolves.toMatchObject({
      id: 'broadcast',
    });
    expect(log.mock.calls).toEqual([
      [
        {
          operation: 'liveBroadcasts',
          broadcastId: 'broadcast',
          outcome: 'success',
        },
      ],
    ]);
  });

  it('logs one failed creation with the reason when the response lacks an ID', async () => {
    const {client, log} = clientWithResponse(Response.json({}));
    await expect(client.create(CREATE_SETTINGS)).rejects.toThrow(
      '응답 형식이 올바르지 않으므로 YouTube 응답을 읽을 수 없습니다.',
    );
    expect(log.mock.calls).toEqual([
      [
        {
          operation: 'liveBroadcasts',
          broadcastId: '',
          outcome: 'failed',
          reason: 'YouTube response did not contain an ID',
        },
      ],
    ]);
  });

  it('reports quota and permission refusals in Korean', async () => {
    let reason = 'quotaExceeded';
    server = createServer((_request, response) => {
      response
        .writeHead(403)
        .end(JSON.stringify({error: {errors: [{reason}]}}));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('No loopback address');
    }
    const client = new YoutubeClient({
      baseUrl: `http://127.0.0.1:${address.port}/`,
      fetch,
      oauth: {
        async token() {
          return 'token';
        },
      },
      log: () => undefined,
    });
    await expect(client.channel()).rejects.toThrow(
      '요청 한도를 초과했으므로 YouTube 요청을 처리할 수 없습니다.',
    );
    reason = 'forbidden';
    await expect(client.channel()).rejects.toThrow(
      'YouTube에서 요청을 거부했습니다.',
    );
  });
  it('signs in with PKCE, refreshes on 401, and waits for an inactive stream', async () => {
    let credentials: OAuthCredentials | null = null;
    let refreshes = 0;
    let calls = 0;
    let exchangeBody = '';
    let bindAttempts = 0;
    let discoveryPages = 0;
    let categoriesAvailable = true;
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/token') {
        let body = '';
        request.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        request.on('end', () => {
          const fields = new URLSearchParams(body);
          if (fields.get('grant_type') === 'refresh_token') refreshes += 1;
          else exchangeBody = body;
          response.end(
            JSON.stringify({
              access_token: refreshes ? 'new' : 'old',
              refresh_token: 'refresh',
              expires_in: 3600,
            }),
          );
        });
        return;
      }
      calls += 1;
      if (request.headers.authorization === 'Bearer old') {
        response.writeHead(401).end('{}');
      } else if (url.pathname === '/videoCategories') {
        expect(url.searchParams.get('regionCode')).toBe('US');
        expect(url.searchParams.get('hl')).toBe('ko');
        if (categoriesAvailable) {
          response.end(
            JSON.stringify({
              items: [
                {id: '22', snippet: {title: '항목 A', assignable: true}},
                {id: '24', snippet: {title: '항목 B', assignable: true}},
                {id: '25', snippet: {title: '항목 C', assignable: false}},
              ],
            }),
          );
        } else {
          response.writeHead(503).end('{}');
        }
      } else if (url.pathname === '/liveStreams') {
        const id = url.searchParams.get('id');
        expect(url.searchParams.get('part')).not.toContain('cdn');
        if (id?.includes(',')) {
          expect(id).toBe('past,older,missing');
          expect(url.searchParams.get('part')).toBe(
            'snippet,status,contentDetails',
          );
          expect(url.searchParams.has('mine')).toBe(false);
        }
        response.end(
          JSON.stringify({
            items: id?.includes(',')
              ? [
                  {id: 'older', snippet: {title: 'Named stream'}},
                  {id: 'past'},
                  {id: 'past'},
                ]
              : [
                  {
                    id: id ?? 'stream',
                    snippet: {title: 'OBS'},
                    status: {streamStatus: 'inactive'},
                  },
                ],
          }),
        );
      } else if (
        url.pathname === '/liveBroadcasts' &&
        request.method === 'POST'
      ) {
        response.end(JSON.stringify({id: 'broadcast'}));
      } else if (url.pathname === '/liveBroadcasts/bind') {
        bindAttempts += 1;
        expect(url.searchParams.get('streamId')).toBe('past');
        if (bindAttempts === 1) {
          response.writeHead(403).end(
            JSON.stringify({
              error: {errors: [{reason: 'liveBroadcastBindingNotAllowed'}]},
            }),
          );
        } else response.end(JSON.stringify({id: 'broadcast'}));
      } else if (
        url.pathname === '/liveBroadcasts' &&
        request.method === 'PUT'
      ) {
        expect(url.searchParams.get('part')).toBe('status');
        response.end(JSON.stringify({id: 'broadcast'}));
      } else if (
        url.pathname === '/liveBroadcasts' &&
        url.searchParams.has('mine')
      ) {
        discoveryPages += 1;
        const pageToken = url.searchParams.get('pageToken');
        expect(Object.fromEntries(url.searchParams)).toEqual({
          part: 'snippet,contentDetails,status',
          mine: 'true',
          broadcastType: 'all',
          maxResults: '50',
          ...(pageToken ? {pageToken: 'second-page'} : {}),
        });
        if (pageToken) {
          response.end(
            JSON.stringify({
              items: [
                {
                  id: 'older-broadcast',
                  contentDetails: {boundStreamId: 'older'},
                  snippet: {actualStartTime: '2026-11-22T00:00:00Z'},
                },
                {
                  id: 'newest',
                  contentDetails: {boundStreamId: 'past'},
                  snippet: {scheduledStartTime: '2026-11-29T16:00:00Z'},
                },
              ],
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            nextPageToken: 'second-page',
            items: [
              {
                id: 'duplicate',
                contentDetails: {boundStreamId: 'past'},
                snippet: {scheduledStartTime: '2026-11-16T00:00:00Z'},
              },
              {id: 'already-listed', contentDetails: {boundStreamId: 'stream'}},
              {id: 'unavailable', contentDetails: {boundStreamId: 'missing'}},
              {id: 'unbound', contentDetails: {boundStreamId: 42}},
            ],
          }),
        );
      } else if (url.pathname === '/videos') {
        response.end(JSON.stringify({id: 'broadcast'}));
      } else if (url.pathname === '/liveBroadcasts/transition') {
        response.end(JSON.stringify({id: 'broadcast'}));
      } else {
        response.end(
          JSON.stringify({
            items: [{id: 'channel', snippet: {title: 'Church'}}],
          }),
        );
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('No loopback address');
    }
    const base = `http://127.0.0.1:${address.port}/`;
    const store: CredentialStore = {
      async read() {
        return credentials;
      },
      async write(value) {
        credentials = value;
      },
      async clear() {
        credentials = null;
      },
    };
    const oauth = new OAuth({
      store,
      fetch,
      authorizationUrl: `${base}authorize`,
      tokenUrl: `${base}token`,
      async openBrowser(value) {
        const url = new URL(value);
        expect(url.searchParams.get('code_challenge_method')).toBe('S256');
        const callback = new URL(url.searchParams.get('redirect_uri') ?? '');
        callback.searchParams.set('state', url.searchParams.get('state') ?? '');
        callback.searchParams.set('code', 'code');
        await fetch(callback);
      },
    });
    await oauth.signIn('client', 'secret');
    expect(new URLSearchParams(exchangeBody).get('code_verifier')).toBeTruthy();
    const client = new YoutubeClient({
      baseUrl: base,
      fetch,
      oauth,
      log: () => undefined,
    });
    expect((await client.channel())?.id).toBe('channel');
    expect(refreshes).toBe(1);
    expect(calls).toBe(2);
    let saved: SavedYoutubeBroadcast | null = null;
    const log = {info: vi.fn(), warn: vi.fn(), error: vi.fn()};
    let selected: Awaited<ReturnType<YoutubePersistence['readStream']>> = {
      id: '',
    };
    const persistence: YoutubePersistence = {
      async readStream() {
        return selected;
      },
      async writeStream(id, name) {
        selected = {id, name};
      },
      async readBroadcast() {
        return saved;
      },
      async writeBroadcast(value) {
        saved = value;
      },
    };
    const controller = new YoutubeController(oauth, client, {
      log,
      writeClipboard: vi.fn(),
      openBrowser: vi.fn(),
      changed: () => undefined,
      persistence,
    });
    await controller.initialize();
    expect(controller.get().signedIn).toBe(true);
    expect(await controller.command({kind: 'listStreams'})).toMatchObject({
      ok: true,
      state: {streams: [{id: 'stream', title: 'OBS'}]},
    });
    await vi.waitFor(() =>
      expect(controller.get()).toMatchObject({
        streams: [
          {id: 'stream', title: 'OBS'},
          {id: 'past', title: '자동 생성된 키 (11월 30일 방송)'},
          {id: 'older', title: '자동 생성된 키 (11월 22일 방송)'},
        ],
      }),
    );
    expect(log.warn).toHaveBeenCalledWith(
      'Could not find some recent YouTube streams',
      'YouTube omitted 1 requested streams',
    );
    expect(discoveryPages).toBe(2);
    expect(
      (await controller.command({kind: 'listStreams'})).state.streams,
    ).toHaveLength(3);
    expect(discoveryPages).toBe(2);

    await controller.command({kind: 'listStreams', refresh: true});
    await vi.waitFor(() => expect(controller.get().streams).toHaveLength(3));
    expect(discoveryPages).toBe(4);

    expect(
      await controller.command({kind: 'pickStream', streamId: 'missing'}),
    ).toMatchObject({ok: false});
    expect(
      await controller.command({kind: 'pickStream', streamId: 'past'}),
    ).toMatchObject({ok: true});
    const created = await controller.command({
      kind: 'create',
      serviceId: 'service',
      settings: {
        title: '예배',
        description: '',
        privacy: 'public',
        category: '22',
        madeForKids: false,
        latency: 'low',
        autoStart: false,
        autoStop: false,
        dvr: true,
        scheduleTime: '2026-11-29T01:00:00Z',
      },
    });
    expect(created.reason).toBe(
      'YouTube에서 스트림 키와 방송의 연결을 확인할 수 없습니다.',
    );
    expect(log.warn).toHaveBeenCalledWith(
      'Could not bind the YouTube broadcast to its stream',
      expect.stringContaining('liveBroadcastBindingNotAllowed'),
    );
    const result = await controller.command({kind: 'start'});
    expect(bindAttempts).toBe(2);
    expect(result).toMatchObject({
      ok: true,
      state: {startArmed: true, signalActive: false},
    });
    controller.dispose();
    let preferences: YoutubePreferences = DEFAULT_BROADCAST_DETAILS;
    const restarted = new YoutubeController(oauth, client, {
      log,
      writeClipboard: vi.fn(),
      openBrowser: vi.fn(),
      changed: () => undefined,
      persistence,
      preferences: {
        async read() {
          return preferences;
        },
        async write(value) {
          preferences = value;
        },
      },
    });
    await restarted.initialize();
    expect(restarted.get().startArmed).toBeUndefined();
    expect(restarted.get()).toMatchObject({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'past',
      streamName: '자동 생성된 키 (11월 30일 방송)',
    });
    expect(
      await restarted.command({
        kind: 'updatePrivacy',
        broadcastId: 'old-broadcast',
        privacy: 'private',
      }),
    ).toMatchObject({ok: false});
    expect(
      await restarted.command({
        kind: 'updatePrivacy',
        broadcastId: 'broadcast',
        privacy: 'private',
      }),
    ).toMatchObject({ok: true, state: {privacy: 'private'}});
    expect(
      await restarted.command({
        kind: 'transitionBroadcast',
        broadcastId: 'broadcast',
        action: 'stop',
      }),
    ).toMatchObject({ok: false});
    expect((await restarted.command({kind: 'stop'})).ok).toBe(true);
    expect(saved).toBeNull();
    const choices = await restarted.command({kind: 'listCategories'});
    expect(choices.ok).toBe(true);
    expect(choices.state.categories).toEqual([
      {id: '22', title: '항목 A'},
      {id: '24', title: '항목 B'},
    ]);
    expect(preferences.categoryName).toBe('항목 A');
    expect(
      (
        await restarted.command({
          kind: 'saveDetails',
          details: {category: '24'},
        })
      ).ok,
    ).toBe(true);
    expect(
      (await restarted.command({kind: 'saveDetails', details: {dvr: false}}))
        .ok,
    ).toBe(true);
    expect(
      (
        await restarted.command({
          kind: 'saveDetails',
          details: {category: '25'},
        })
      ).ok,
    ).toBe(false);
    expect(preferences).toMatchObject({
      category: '24',
      categoryName: '항목 B',
      dvr: false,
    });
    categoriesAvailable = false;
    const offline = await restarted.command({kind: 'listCategories'});
    expect(offline.ok).toBe(false);
    expect(offline.state.categories).toBeUndefined();
    expect(offline.state.categoryName).toBe('항목 B');
    expect(
      (await restarted.command({kind: 'signOut'})).state.categoryName,
    ).toBe('항목 B');
    restarted.dispose();
    expect(credentials).toBeNull();
  });
});
