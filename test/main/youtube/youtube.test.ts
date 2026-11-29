import {createServer, type Server} from 'node:http';
import {once} from 'node:events';
import {afterEach, describe, expect, it} from 'vitest';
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
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import type {YoutubePersistence} from '@main/youtube/persistence';

let server: Server | undefined;
afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server?.close(error => (error ? reject(error) : resolve())),
    );
  }
  server = undefined;
});

describe('YouTube account and broadcast', () => {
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
    await expect(client.channel()).rejects.toThrow('할당량');
    reason = 'forbidden';
    await expect(client.channel()).rejects.toThrow('권한');
  });
  it('signs in with PKCE, refreshes on 401, and refuses an inactive stream', async () => {
    let credentials: OAuthCredentials | null = null;
    let refreshes = 0;
    let calls = 0;
    let exchangeBody = '';
    let bindAttempts = 0;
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
        expect(url.searchParams.get('regionCode')).toBe('KR');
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
        response.end(
          JSON.stringify({
            items: [
              {
                id: 'stream',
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
        if (bindAttempts === 1) response.writeHead(403).end('{}');
        else response.end(JSON.stringify({id: 'broadcast'}));
      } else if (
        url.pathname === '/liveBroadcasts' &&
        request.method === 'PUT'
      ) {
        expect(url.searchParams.get('part')).toBe('status');
        response.end(JSON.stringify({id: 'broadcast'}));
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
    let selected = '';
    const persistence: YoutubePersistence = {
      async readStream() {
        return selected;
      },
      async writeStream(id) {
        selected = id;
      },
      async readBroadcast() {
        return saved;
      },
      async writeBroadcast(value) {
        saved = value;
      },
    };
    const controller = new YoutubeController(oauth, client, {
      changed: () => undefined,
      persistence,
    });
    await controller.command({kind: 'listStreams'});
    await controller.command({kind: 'pickStream', streamId: 'stream'});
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
    expect(created.reason).toContain('방송은 만들었지만');
    const result = await controller.command({kind: 'start'});
    expect(bindAttempts).toBe(2);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('OBS');
    controller.dispose();
    let preferences: YoutubePreferences = DEFAULT_BROADCAST_DETAILS;
    const restarted = new YoutubeController(oauth, client, {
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
    expect(restarted.get()).toMatchObject({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'stream',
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
