import {afterEach, describe, expect, it, vi} from 'vitest';
import {YoutubeClient} from '@main/youtube/client';
import {YoutubeController} from '@main/youtube/controller';
import {OAuth} from '@main/youtube/oauth';
import {YoutubeError} from '@main/youtube/failure';
import type {StudioBrowser} from '@main/youtube/studioBrowser';
import type {YoutubePersistence} from '@main/youtube/persistence';
import {
  applyStudioSettings,
  type StudioPage,
  type StudioSettingsResult,
} from '@main/youtube/studioChat';

const ACCESS_TOKEN = 'test-access-token';
const REFRESH_TOKEN = 'test-refresh-token';
const CLIENT_SECRET = 'test-client-secret';
const AUTHORIZATION_CODE = 'test-authorization-code';

function failure(): Error {
  return new Error(`Transport failed with ${ACCESS_TOKEN}`, {
    cause: Object.assign(new Error(`${REFRESH_TOKEN} ${AUTHORIZATION_CODE}`), {
      code: 'ECONNRESET',
      request: {client_secret: CLIENT_SECRET},
    }),
  });
}

function setup(
  studio?: Pick<
    StudioBrowser,
    'checkAccount' | 'signIn' | 'signOut' | 'applySettings'
  >,
) {
  const oauth = new OAuth({
    store: {read: vi.fn(), write: vi.fn(), clear: vi.fn()},
    openBrowser: vi.fn(),
    authorizationUrl: 'https://example.test/authorize',
    tokenUrl: 'https://example.test/token',
    fetch: vi.fn(),
  });
  vi.spyOn(oauth, 'signedIn').mockResolvedValue(true);
  vi.spyOn(oauth, 'clientId').mockResolvedValue('client');
  const fetch = vi.fn<typeof globalThis.fetch>();
  const callLog = vi.fn();
  const client = new YoutubeClient({
    baseUrl: 'https://example.test/',
    fetch,
    oauth,
    log: callLog,
    onQuotaExceeded: (): void => controller.pauseForQuota(),
  });
  vi.spyOn(client, 'channel').mockResolvedValue(undefined);
  const persistence = {
    readBroadcast: vi.fn().mockResolvedValue(null),
    readStream: vi.fn().mockResolvedValue({id: 'stream'}),
    writeBroadcast: vi
      .fn<YoutubePersistence['writeBroadcast']>()
      .mockResolvedValue(undefined),
    writeStream: vi.fn(),
  };
  const preferences = {read: vi.fn(), write: vi.fn()};
  const log = {info: vi.fn(), warn: vi.fn(), error: vi.fn()};
  const changed = vi.fn();
  const openBrowser = vi.fn<(url: string) => Promise<void>>();
  const writeClipboard = vi
    .fn<(text: string) => Promise<void>>()
    .mockResolvedValue(undefined);
  const controller = new YoutubeController(oauth, client, {
    changed,
    persistence,
    preferences,
    log,
    writeClipboard,
    openBrowser,
    serviceName: async id =>
      id === 'service' ? 'Service A' : id === 'other' ? 'Service B' : undefined,
    ...(studio ? {studio} : {}),
  });
  return {
    controller,
    oauth,
    client,
    persistence,
    preferences,
    log,
    changed,
    writeClipboard,
    openBrowser,
    fetch,
    callLog,
  };
}

function expectLogged(log: ReturnType<typeof setup>['log'], message: string) {
  const calls = [...log.warn.mock.calls, ...log.error.mock.calls];
  expect(calls).toEqual([[message, expect.stringContaining('ECONNRESET')]]);
  const text = JSON.stringify(calls);
  for (const secret of [
    ACCESS_TOKEN,
    REFRESH_TOKEN,
    CLIENT_SECRET,
    AUTHORIZATION_CODE,
  ]) {
    expect(text).not.toContain(secret);
  }
}

const TRACKED = {
  broadcastId: 'broadcast',
  streamId: 'stream',
  serviceId: 'service',
  bound: true,
};

const VERIFIED_AT = '2026-12-18T11:31:00.000Z';
const VERIFIED_STUDIO = {
  broadcastId: TRACKED.broadcastId,
  studioChat: {status: 'off', verifiedAt: VERIFIED_AT},
  studioComments: {status: 'paused', verifiedAt: VERIFIED_AT},
  studioReplay: {status: 'on', verifiedAt: VERIFIED_AT},
} as const;
const TRACKED_WITH_STUDIO = {...TRACKED, studio: VERIFIED_STUDIO};

it.each(['complete', 'missing', 'partial', 'foreign', 'signed-out'] as const)(
  'restores Studio results and reads only when needed (%s)',
  async scenario => {
    vi.useFakeTimers();
    const result = {
      chat: {status: 'off'},
      comments: {status: 'paused'},
      replay: {status: 'on'},
    } as const;
    const reading = Promise.withResolvers<StudioSettingsResult>();
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue(
          scenario === 'signed-out' ? 'signed-out' : 'signed-in',
        ),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi
        .fn<StudioBrowser['applySettings']>()
        .mockReturnValue(reading.promise),
    };
    const {controller, persistence, client, changed} = setup(studio);
    const saved =
      scenario === 'complete'
        ? TRACKED_WITH_STUDIO
        : scenario === 'foreign'
          ? {...TRACKED, studio: {...VERIFIED_STUDIO, broadcastId: 'other'}}
          : scenario === 'partial'
            ? {
                ...TRACKED,
                studio: {
                  broadcastId: TRACKED.broadcastId,
                  studioChat: VERIFIED_STUDIO.studioChat,
                },
              }
            : TRACKED;
    persistence.readBroadcast.mockResolvedValue(saved);
    vi.spyOn(client, 'broadcast').mockResolvedValue({
      id: TRACKED.broadcastId,
      status: {lifeCycleStatus: 'live'},
    });
    vi.spyOn(client, 'stream').mockResolvedValue(undefined);
    try {
      await controller.initialize();
      if (scenario === 'complete') {
        expect(controller.get()).toMatchObject({
          studioChat: result.chat,
          studioComments: result.comments,
          studioReplay: result.replay,
        });
        expect(studio.applySettings).not.toHaveBeenCalled();
      } else if (scenario === 'signed-out') {
        expect(studio.applySettings).not.toHaveBeenCalled();
        expect(controller.get().studioChat).toBeUndefined();
      } else {
        expect(controller.get()).toMatchObject({
          studioChat: {status: 'pending'},
          studioComments: {status: 'pending'},
          studioReplay: {status: 'pending'},
        });
        if (scenario === 'foreign') {
          expect(changed).not.toHaveBeenCalledWith(
            expect.objectContaining({studioChat: {status: 'off'}}),
          );
        }
        expect(studio.applySettings).toHaveBeenCalledExactlyOnceWith(
          expect.any(Promise),
          'read',
          expect.anything(),
        );
        expect(await studio.applySettings.mock.calls[0]?.[0]).toBe(
          TRACKED.broadcastId,
        );
        reading.resolve(result);
        await vi.advanceTimersByTimeAsync(0);
        const verifiedAt = new Date().toISOString();
        expect(persistence.writeBroadcast).toHaveBeenLastCalledWith({
          ...TRACKED,
          studio: {
            broadcastId: TRACKED.broadcastId,
            studioChat: {...result.chat, verifiedAt},
            studioComments: {...result.comments, verifiedAt},
            studioReplay: {...result.replay, verifiedAt},
          },
        });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(studio.applySettings).toHaveBeenCalledOnce();
      }
    } finally {
      reading.resolve(result);
      controller.dispose();
      vi.useRealTimers();
    }
  },
);

const ATTACH = {
  kind: 'attachBroadcast',
  serviceId: 'other',
  broadcastId: 'studio-broadcast',
} as const;
const STUDIO_BROADCAST = {
  id: ATTACH.broadcastId,
  snippet: {
    title: 'Studio broadcast',
    description: 'Studio description',
    scheduledStartTime: '2026-12-20T01:00:00Z',
  },
  status: {lifeCycleStatus: 'ready', privacyStatus: 'unlisted'},
};

it('lists broadcasts only on explicit reads, including while the tab is visible', async () => {
  vi.useFakeTimers();
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const list = vi.spyOn(client, 'selectableBroadcasts').mockResolvedValue([]);
  vi.spyOn(client, 'broadcast').mockResolvedValue({
    id: TRACKED.broadcastId,
    status: {lifeCycleStatus: 'ready'},
  });
  vi.spyOn(client, 'stream').mockResolvedValue(undefined);
  try {
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(list).not.toHaveBeenCalled();
    expect(await controller.command({kind: 'listBroadcasts'})).toMatchObject({
      ok: true,
      broadcasts: [],
    });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(list).toHaveBeenCalledOnce();
    await controller.command({kind: 'listBroadcasts'});
    expect(list).toHaveBeenCalledTimes(2);
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it.each(['stream', 'old-stream'])(
  'attaches a Studio broadcast bound to %s with only the necessary stream write',
  async boundStreamId => {
    vi.useFakeTimers();
    const read = {
      chat: {status: 'on'},
      comments: {status: 'paused'},
      replay: {status: 'off'},
    } as const;
    const studio = {
      checkAccount: vi.fn().mockResolvedValue('signed-in'),
      signIn: vi.fn(),
      signOut: vi.fn(),
      applySettings: vi.fn<StudioBrowser['applySettings']>(
        async (target, _mode, run) => {
          await target;
          run?.result?.('studioReplay', read.replay);
          run?.result?.('studioComments', read.comments);
          run?.result?.('studioChat', read.chat);
          return read;
        },
      ),
    };
    const {controller, client, persistence, log, fetch, changed} =
      setup(studio);
    persistence.readBroadcast.mockResolvedValue(TRACKED_WITH_STUDIO);
    vi.spyOn(client, 'broadcast').mockImplementation(async id =>
      id === STUDIO_BROADCAST.id
        ? {...STUDIO_BROADCAST, contentDetails: {boundStreamId}}
        : {id, status: {lifeCycleStatus: 'ready'}},
    );
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    const bind = vi.spyOn(client, 'bind').mockResolvedValue(STUDIO_BROADCAST);
    try {
      await controller.initialize();
      await vi.advanceTimersByTimeAsync(0);
      expect(await controller.command(ATTACH)).toMatchObject({
        ok: true,
        state: {
          broadcastId: STUDIO_BROADCAST.id,
          serviceId: ATTACH.serviceId,
          title: 'Studio broadcast',
          description: 'Studio description',
          scheduledStart: '2026-12-20T01:00:00.000Z',
          privacy: 'unlisted',
          lifecycle: 'ready',
        },
      });
      if (boundStreamId === 'stream') expect(bind).not.toHaveBeenCalled();
      else {
        expect(bind).toHaveBeenCalledExactlyOnceWith(
          STUDIO_BROADCAST.id,
          'stream',
        );
      }
      expect(persistence.writeBroadcast).toHaveBeenNthCalledWith(1, {
        broadcastId: STUDIO_BROADCAST.id,
        serviceId: ATTACH.serviceId,
        streamId: 'stream',
        bound: true,
      });
      expect(studio.applySettings).toHaveBeenCalledOnce();
      expect(studio.applySettings).toHaveBeenCalledWith(
        expect.any(Promise),
        'read',
        expect.any(Object),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({
          studioReplay: read.replay,
          studioComments: {status: 'pending', step: 'browser'},
          studioChat: {status: 'pending', step: 'browser'},
        }),
      );
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({
          studioReplay: read.replay,
          studioComments: read.comments,
          studioChat: {status: 'pending', step: 'browser'},
        }),
      );
      expect(controller.get()).toMatchObject({
        studioChat: {status: 'on'},
        studioComments: {status: 'paused'},
        studioReplay: {status: 'off'},
      });
      expect(
        log.info.mock.calls.filter(
          ([message]) => message === 'Replaced the tracked YouTube broadcast',
        ),
      ).toHaveLength(1);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  },
);

it.each([
  ['live', 'ready', 1],
  ['ready', 'complete', 2],
] as const)(
  'refuses take-over with tracked status %s and selected status %s',
  async (tracked, selected, reads) => {
    vi.useFakeTimers();
    const {controller, client, persistence, fetch} = setup();
    persistence.readBroadcast.mockResolvedValue(TRACKED);
    const broadcast = vi
      .spyOn(client, 'broadcast')
      .mockImplementation(async id => ({
        id,
        status: {
          lifeCycleStatus: id === TRACKED.broadcastId ? tracked : selected,
        },
      }));
    vi.spyOn(client, 'stream').mockResolvedValue(undefined);
    try {
      await controller.initialize();
      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(await controller.command(ATTACH)).toMatchObject({
        ok: false,
        state: {broadcastId: TRACKED.broadcastId},
      });
      expect(broadcast).toHaveBeenCalledTimes(reads);
      expect(persistence.writeBroadcast).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  },
);

it('does not poll a restored broadcast while the tab stays hidden', async () => {
  vi.useFakeTimers();
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const broadcast = vi.spyOn(client, 'broadcast').mockResolvedValue({
    id: TRACKED.broadcastId,
    status: {lifeCycleStatus: 'ready'},
  });
  const stream = vi.spyOn(client, 'stream').mockResolvedValue(undefined);
  try {
    await controller.initialize();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(broadcast).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('pauses polling on a YouTube quota response until midnight Pacific', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T07:00:00Z'));
  const resetAt = Date.parse('2026-12-14T08:00:00Z');
  const {controller, persistence, oauth, fetch, log} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  vi.spyOn(oauth, 'token').mockResolvedValue(ACCESS_TOKEN);
  fetch
    .mockResolvedValueOnce(
      Response.json(
        {error: {errors: [{reason: 'quotaExceeded'}]}},
        {status: 403},
      ),
    )
    .mockResolvedValueOnce(
      Response.json({
        items: [{id: TRACKED.broadcastId, status: {lifeCycleStatus: 'ready'}}],
      }),
    )
    .mockResolvedValueOnce(Response.json({items: []}));
  try {
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.get().quotaResetAt).toBe(resetAt);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000 - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(controller.get().quotaResetAt).toBeUndefined();
    expect(controller.get().lifecycle).toBe('ready');
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('lets the operator start during a quota pause and resumes status checks after success', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T07:00:00Z'));
  const {controller, persistence, oauth, fetch, log} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  vi.spyOn(oauth, 'token').mockResolvedValue(ACCESS_TOKEN);
  const ready = {id: TRACKED.broadcastId, status: {lifeCycleStatus: 'ready'}};
  const live = {...ready, status: {lifeCycleStatus: 'live'}};
  const activeStream = {
    id: TRACKED.streamId,
    status: {streamStatus: 'active', healthStatus: {status: 'good'}},
  };
  fetch
    .mockResolvedValueOnce(
      Response.json(
        {error: {errors: [{reason: 'dailyLimitExceeded'}]}},
        {status: 403},
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        {error: {errors: [{reason: 'rateLimitExceeded'}]}},
        {status: 403},
      ),
    )
    .mockResolvedValueOnce(Response.json({items: [activeStream]}))
    .mockResolvedValueOnce(Response.json({items: [ready]}))
    .mockResolvedValueOnce(Response.json(live))
    .mockResolvedValueOnce(Response.json({items: [live]}))
    .mockResolvedValueOnce(Response.json({items: [activeStream]}));
  try {
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect((await controller.command({kind: 'start'})).ok).toBe(false);
    expect(controller.get().quotaResetAt).toBe(
      Date.parse('2026-12-14T08:00:00Z'),
    );
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect((await controller.command({kind: 'start'})).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(7);
    expect(controller.get()).toMatchObject({lifecycle: 'live', health: 'good'});
    expect(controller.get().quotaResetAt).toBeUndefined();
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('finds a new signal while the tab stays open and stops polling when the tab closes', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T07:00:00Z'));
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const broadcast = vi.spyOn(client, 'broadcast').mockResolvedValue({
    id: TRACKED.broadcastId,
    snippet: {scheduledStartTime: '2026-12-14T08:00:00Z'},
    status: {lifeCycleStatus: 'ready'},
  });
  const stream = vi
    .spyOn(client, 'stream')
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({
      id: 'stream',
      status: {healthStatus: {status: 'good'}},
    })
    .mockResolvedValue(undefined);
  try {
    await controller.initialize();
    await vi.advanceTimersByTimeAsync(0);
    expect(broadcast).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.get().health).toBe('noData');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(stream).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.get().health).toBe('good');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(stream).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.get().health).toBe('noData');
    controller.setBroadcastTabVisible(false);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(broadcast).toHaveBeenCalledTimes(3);
    expect(stream).toHaveBeenCalledTimes(3);
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('reports Studio sign-in separately from a successful broadcast edit', async () => {
  const studio = {
    checkAccount: vi
      .fn<StudioBrowser['checkAccount']>()
      .mockResolvedValue('signed-in'),
    signIn: vi.fn<StudioBrowser['signIn']>(),
    signOut: vi.fn<StudioBrowser['signOut']>(),
    applySettings: vi.fn<StudioBrowser['applySettings']>().mockResolvedValue({
      chat: {status: 'signed-out'},
      comments: {status: 'signed-out'},
      replay: {status: 'signed-out'},
    }),
  };
  const {controller, client, persistence} = setup(studio);
  persistence.readBroadcast.mockResolvedValue(TRACKED_WITH_STUDIO);
  const update = vi
    .spyOn(client, 'update')
    .mockResolvedValue({id: TRACKED.broadcastId});
  await controller.initialize();
  try {
    const reply = await controller.command({
      kind: 'updateBroadcast',
      broadcastId: TRACKED.broadcastId,
      title: 'New title',
      description: '',
      privacy: 'private',
    });
    expect(reply).toMatchObject({
      ok: true,
      state: {
        title: 'New title',
        signedIn: true,
        studioAccount: 'signed-out',
        studioChat: {status: 'signed-out'},
      },
    });
    expect(studio.applySettings).toHaveBeenCalledExactlyOnceWith(
      TRACKED.broadcastId,
      {comments: true, unlistReplay: false},
      expect.anything(),
    );
    expect(update.mock.invocationCallOrder[0] ?? Infinity).toBeLessThan(
      studio.applySettings.mock.invocationCallOrder[0] ?? 0,
    );
  } finally {
    controller.dispose();
  }
});

it.each([
  [
    {
      status: 'failed',
      step: 'edit',
      detail: 'page broadcast complete 1920x1080; 수정 0',
    } as const,
    {status: 'failed', step: 'edit'},
    [
      'warn',
      `Could not verify Studio live chat for ${TRACKED.broadcastId} at step edit`,
      'page broadcast complete 1920x1080; 수정 0',
    ],
  ],
  [
    {status: 'off'} as const,
    {status: 'off'},
    ['info', `Verified Studio live chat off for ${TRACKED.broadcastId}`],
  ],
])(
  'logs the Studio chat result %o and shows only its status and step',
  async (result, shown, [level, ...logged]) => {
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi.fn<StudioBrowser['applySettings']>().mockResolvedValue({
        chat: result,
        comments: {status: 'on'},
        replay: {status: 'off'},
      }),
    };
    const {controller, client, persistence, log} = setup(studio);
    persistence.readBroadcast.mockResolvedValue(TRACKED_WITH_STUDIO);
    vi.spyOn(client, 'update').mockResolvedValue({id: TRACKED.broadcastId});
    await controller.initialize();
    try {
      const reply = await controller.command({
        kind: 'updateBroadcast',
        broadcastId: TRACKED.broadcastId,
        title: 'New title',
        description: '',
        privacy: 'private',
      });
      expect(reply).toMatchObject({ok: true});
      expect(reply.ok && reply.state.studioChat).toStrictEqual(shown);
      const calls =
        level === 'info' ? log.info.mock.calls : log.warn.mock.calls;
      expect(calls).toContainEqual(logged);
    } finally {
      controller.dispose();
    }
  },
);

it('reports Studio sign-out independently of the Google account', async () => {
  const studio = {
    checkAccount: vi
      .fn<StudioBrowser['checkAccount']>()
      .mockResolvedValue('signed-in'),
    signIn: vi.fn<StudioBrowser['signIn']>(async report => {
      report('signed-in');
    }),
    signOut: vi.fn<StudioBrowser['signOut']>().mockResolvedValue(undefined),
    applySettings: vi.fn<StudioBrowser['applySettings']>(),
  };
  const {controller, changed, oauth} = setup(studio);
  const signOutGoogle = vi.spyOn(oauth, 'signOut').mockResolvedValue(undefined);
  await controller.initialize();
  try {
    const reason = '스튜디오에서 로그아웃할 수 없습니다.';
    studio.signOut.mockRejectedValueOnce(new YoutubeError(reason));
    expect(await controller.command({kind: 'signOutStudio'})).toMatchObject({
      ok: false,
      reason,
      state: {signedIn: true, studioAccount: 'signed-in'},
    });
    expect(await controller.command({kind: 'signOutStudio'})).toMatchObject({
      ok: true,
      state: {signedIn: true, studioAccount: 'signed-out'},
    });
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({studioAccount: 'signed-out'}),
    );
    expect(signOutGoogle).not.toHaveBeenCalled();

    await controller.command({kind: 'signInStudio'});
    studio.signOut.mockClear();
    const googleReply = await controller.command({kind: 'signOut'});
    expect(googleReply).toMatchObject({
      ok: true,
      state: {signedIn: false, studioAccount: 'signed-in'},
    });
    expect(studio.signOut).not.toHaveBeenCalled();

    expect(signOutGoogle).toHaveBeenCalledExactlyOnceWith();
  } finally {
    controller.dispose();
  }
});

it('opens the current broadcast in the browser only on request', async () => {
  const {controller, persistence, openBrowser} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  await controller.initialize();
  try {
    expect(openBrowser).not.toHaveBeenCalled();
    const reply = await controller.command({
      kind: 'openStudio',
      broadcastId: TRACKED.broadcastId,
    });
    expect(reply.ok).toBe(true);
    expect(openBrowser).toHaveBeenCalledExactlyOnceWith(
      'https://studio.youtube.com/video/broadcast/livestreaming?hl=ko',
    );
  } finally {
    controller.dispose();
  }
});

it('rejects a stale Studio request and reports a browser launch failure', async () => {
  const {controller, persistence, openBrowser} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  await controller.initialize();
  try {
    const stale = await controller.command({
      kind: 'openStudio',
      broadcastId: 'old-broadcast',
    });
    expect(stale.ok).toBe(false);
    expect(openBrowser).not.toHaveBeenCalled();
    openBrowser.mockRejectedValueOnce(new Error('No browser handler'));
    const failed = await controller.command({
      kind: 'openStudio',
      broadcastId: TRACKED.broadcastId,
    });
    expect(failed).toMatchObject({
      ok: false,
      reason: '기본 브라우저에서 YouTube Studio를 열 수 없습니다.',
      state: {broadcastId: TRACKED.broadcastId},
    });
  } finally {
    controller.dispose();
  }
});

it('saves only the successful current-broadcast options as new defaults', async () => {
  const {controller, client, persistence, preferences} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const content = vi
    .spyOn(client, 'updateContentDetails')
    .mockResolvedValue(undefined);
  const audience = vi
    .spyOn(client, 'updateMadeForKids')
    .mockRejectedValue(new YoutubeError('YouTube에서 이 요청을 거부했습니다.'));
  const license = vi.spyOn(client, 'updateLicense').mockResolvedValue();
  const thumbnail = vi
    .spyOn(client, 'setThumbnail')
    .mockResolvedValue(undefined);
  const image = {
    name: 'replacement.png',
    mime: 'image/png',
    data: 'iVBORw0KGgo=',
  } as const;
  try {
    await controller.initialize();
    const result = await controller.command({
      kind: 'saveBroadcastOptions',
      broadcastId: 'broadcast',
      details: {dvr: false, madeForKids: true, license: 'creativeCommon'},
      thumbnail: image,
    });
    expect(content).toHaveBeenCalledWith('broadcast', {dvr: false});
    expect(audience).toHaveBeenCalledWith('broadcast', true);
    expect(license).toHaveBeenCalledWith('broadcast', 'creativeCommon');
    expect(thumbnail).toHaveBeenCalledWith('broadcast', image);
    expect(preferences.write).toHaveBeenCalledOnce();
    expect(preferences.write).toHaveBeenCalledWith(
      expect.objectContaining({
        dvr: false,
        madeForKids: false,
        license: 'creativeCommon',
        thumbnail: image,
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      thumbnailSaved: true,
      state: {details: {dvr: false, madeForKids: false}},
    });
    expect(result.reason).toContain('아동용 영상');
  } finally {
    controller.dispose();
  }
});

it('reports a rejected license without saving it as a default', async () => {
  const {controller, client, persistence, preferences} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  vi.spyOn(client, 'updateLicense').mockRejectedValue(
    new YoutubeError('YouTube에서 이 요청을 거부했습니다.'),
  );
  await controller.initialize();
  try {
    const reply = await controller.command({
      kind: 'saveBroadcastOptions',
      broadcastId: TRACKED.broadcastId,
      details: {license: 'creativeCommon'},
    });
    expect(reply).toMatchObject({
      ok: false,
    });
    expect(reply.reason).toContain('라이선스');
    expect(preferences.write).not.toHaveBeenCalled();
  } finally {
    controller.dispose();
  }
});

it.each(['off', 'failed'] as const)(
  'saves comments only when the current broadcast confirms the requested setting (%s)',
  async status => {
    const detail = 'page broadcast complete; comments on';
    const comments =
      status === 'off'
        ? ({status} as const)
        : ({status, step: 'comments', detail} as const);
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi.fn<StudioBrowser['applySettings']>().mockResolvedValue({
        chat: {status: 'off'},
        comments,
        replay: {status: 'off'},
      }),
    };
    const {controller, persistence, preferences, client, changed, log} =
      setup(studio);
    persistence.readBroadcast.mockResolvedValue(TRACKED_WITH_STUDIO);
    const content = vi.spyOn(client, 'updateContentDetails');
    await controller.initialize();
    try {
      const reply = await controller.command({
        kind: 'saveBroadcastOptions',
        broadcastId: TRACKED.broadcastId,
        details: {comments: false},
      });
      expect(studio.applySettings).toHaveBeenCalledExactlyOnceWith(
        TRACKED.broadcastId,
        {comments: false, unlistReplay: false},
        expect.anything(),
      );
      expect(content).not.toHaveBeenCalled();
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({
          studioChat: {status: 'pending', step: 'browser'},
          studioComments: {status: 'pending', step: 'browser'},
        }),
      );
      if (status === 'off') {
        expect(reply.ok).toBe(true);
        expect(reply.state.studioComments).toEqual({status: 'off'});
        expect(preferences.write).toHaveBeenCalledOnce();
        expect(reply.state.details?.comments).toBe(false);
      } else {
        expect(reply.ok).toBe(false);
        expect(reply.reason).toContain('댓글');
        expect(reply.state.studioComments).toEqual({
          status: 'failed',
          step: 'comments',
        });
        expect(preferences.write).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledWith(
          'Could not verify Studio comments for broadcast at step comments',
          detail,
        );
      }
    } finally {
      controller.dispose();
    }
  },
);

it.each([true, false])(
  'saves the active broadcast replay default only after verification (%s)',
  async verified => {
    const replay = verified
      ? ({status: 'on'} as const)
      : ({
          status: 'failed',
          step: 'verify',
          detail: 'replay row present; state off',
          screenshot: 'studio-broadcast-verify.jpg',
        } as const);
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi.fn<StudioBrowser['applySettings']>().mockResolvedValue({
        chat: {status: 'off'},
        comments: {status: 'on'},
        replay,
      }),
    };
    const {controller, persistence, preferences, client, changed, log} =
      setup(studio);
    persistence.readBroadcast.mockResolvedValue(TRACKED_WITH_STUDIO);
    const content = vi.spyOn(client, 'updateContentDetails');
    await controller.initialize();
    try {
      const reply = await controller.command({
        kind: 'saveBroadcastOptions',
        broadcastId: TRACKED.broadcastId,
        details: {unlistReplay: true},
      });
      expect(studio.applySettings).toHaveBeenCalledExactlyOnceWith(
        TRACKED.broadcastId,
        {comments: true, unlistReplay: true},
        expect.anything(),
      );
      expect(content).not.toHaveBeenCalled();
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({
          studioReplay: {status: 'pending', step: 'browser'},
        }),
      );
      expect(reply.state.broadcastId).toBe(TRACKED.broadcastId);
      expect(reply.ok).toBe(verified);
      if (verified) {
        expect(reply.state.studioReplay).toEqual({status: 'on'});
        expect(preferences.write).toHaveBeenCalledWith(
          expect.objectContaining({unlistReplay: true}),
        );
      } else {
        expect(reply.reason).toContain('다시보기 설정을 확인할 수 없습니다.');
        expect(reply.state.studioReplay).toEqual({
          status: 'failed',
          step: 'verify',
        });
        expect(preferences.write).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledWith(
          'Could not verify Studio replay for broadcast at step verify (studio-broadcast-verify.jpg)',
          'replay row present; state off',
        );
      }
    } finally {
      controller.dispose();
    }
  },
);

it('refuses a stale options target and an incompatible default without writes', async () => {
  const {controller, client, preferences} = setup();
  const content = vi.spyOn(client, 'updateContentDetails');
  try {
    await controller.initialize();
    const stale = await controller.command({
      kind: 'saveBroadcastOptions',
      broadcastId: 'old',
      details: {embed: false},
    });
    expect(stale.ok).toBe(false);
    expect(stale.reason).toBe('방송이 바뀌었습니다.');
    const incompatible = await controller.command({
      kind: 'saveBroadcastOptions',
      broadcastId: null,
      details: {latency: 'ultraLow', captions: 'closedCaptionsEmbedded'},
    });
    expect(incompatible.ok).toBe(false);
    expect(incompatible.reason).toContain('자막');
    expect(preferences.write).not.toHaveBeenCalled();
    expect(content).not.toHaveBeenCalled();
  } finally {
    controller.dispose();
  }
});

it.each(['ready', 'complete'])(
  'deletes a current %s broadcast and keeps its selected stream',
  async lifecycle => {
    const {controller, client, persistence} = setup();
    persistence.readBroadcast.mockResolvedValue(TRACKED);
    vi.spyOn(client, 'broadcast').mockResolvedValue({
      id: 'broadcast',
      status: {lifeCycleStatus: lifecycle},
    });
    const remove = vi
      .spyOn(client, 'deleteBroadcast')
      .mockResolvedValue(undefined);
    try {
      await controller.initialize();
      const result = await controller.command({
        kind: 'deleteBroadcast',
        broadcastId: 'broadcast',
      });
      expect(remove).toHaveBeenCalledWith('broadcast');
      expect(persistence.writeBroadcast).toHaveBeenCalledWith(null);
      expect(result).toMatchObject({ok: true, state: {streamId: 'stream'}});
      expect(result.state.broadcastId).toBeUndefined();
      expect(result.state.link).toBeUndefined();
    } finally {
      controller.dispose();
    }
  },
);

it('refuses to delete when the requested ID changed or YouTube says it went live', async () => {
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const read = vi.spyOn(client, 'broadcast').mockResolvedValue({
    id: 'broadcast',
    status: {lifeCycleStatus: 'live'},
  });
  const remove = vi
    .spyOn(client, 'deleteBroadcast')
    .mockResolvedValue(undefined);
  try {
    await controller.initialize();
    expect(
      await controller.command({kind: 'deleteBroadcast', broadcastId: 'old'}),
    ).toMatchObject({ok: false});
    expect(read).not.toHaveBeenCalled();
    const live = await controller.command({
      kind: 'deleteBroadcast',
      broadcastId: 'broadcast',
    });
    expect(live).toMatchObject({
      ok: false,
      state: {lifecycle: 'live'},
    });
    expect(live.reason).toContain('먼저 중단');
    expect(remove).not.toHaveBeenCalled();
    expect(persistence.writeBroadcast).not.toHaveBeenCalled();
  } finally {
    controller.dispose();
  }
});

it('reconciles a deleted broadcast after a temporary persistence failure', async () => {
  vi.useFakeTimers();
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  persistence.writeBroadcast
    .mockRejectedValueOnce(new Error('Disk busy'))
    .mockResolvedValue(undefined);
  const read = vi.spyOn(client, 'broadcast').mockResolvedValueOnce({
    id: 'broadcast',
    status: {lifeCycleStatus: 'ready'},
  });
  const remove = vi
    .spyOn(client, 'deleteBroadcast')
    .mockResolvedValue(undefined);
  try {
    await controller.initialize();
    const result = await controller.command({
      kind: 'deleteBroadcast',
      broadcastId: 'broadcast',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('YouTube에서 방송을 삭제했습니다.');
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.get().broadcastId).toBeUndefined();
    expect(controller.get().reason).toBeUndefined();
    expect(persistence.writeBroadcast.mock.calls).toEqual([[null], [null]]);
    expect(read).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('forgets a saved broadcast after two consecutive empty status polls', async () => {
  vi.useFakeTimers();
  const {controller, client, persistence, log} = setup();
  persistence.readBroadcast.mockResolvedValue(TRACKED);
  const read = vi.spyOn(client, 'broadcast').mockResolvedValue(undefined);
  vi.spyOn(client, 'stream').mockResolvedValue(undefined);
  const update = vi.spyOn(client, 'updatePrivacy').mockResolvedValue(undefined);
  try {
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledWith('broadcast');
    expect(persistence.writeBroadcast).not.toHaveBeenCalled();
    const reply = await controller.command({
      kind: 'updatePrivacy',
      broadcastId: 'broadcast',
      privacy: 'private',
    });
    expect(reply).toMatchObject({
      ok: true,
      state: {broadcastId: 'broadcast', privacy: 'private'},
    });
    expect(update).toHaveBeenCalledWith('broadcast', 'private');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(persistence.writeBroadcast).toHaveBeenCalledExactlyOnceWith(null);
    expect(controller.get().broadcastId).toBeUndefined();
    expect(controller.get().serviceId).toBeUndefined();
    expect(controller.get().serviceName).toBeUndefined();
    expect(controller.get().link).toBeUndefined();
    expect(log.info).toHaveBeenCalledExactlyOnceWith(
      'Saved broadcast no longer on YouTube',
      {
        broadcastId: 'broadcast',
        serviceId: 'service',
        serviceName: 'Service A',
      },
    );
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it.each(['partial broadcast', 'failed request'] as const)(
  'restarts the missing broadcast check after a %s',
  async response => {
    vi.useFakeTimers();
    const {controller, client, persistence} = setup();
    persistence.readBroadcast.mockResolvedValue(TRACKED);
    const read = vi.spyOn(client, 'broadcast').mockResolvedValueOnce(undefined);
    if (response === 'partial broadcast') {
      read.mockResolvedValueOnce({
        id: TRACKED.broadcastId,
        snippet: {title: 'Known title'},
      });
    } else {
      read.mockRejectedValueOnce(failure());
    }
    read.mockResolvedValue(undefined);
    vi.spyOn(client, 'stream').mockResolvedValue(undefined);
    try {
      await controller.initialize();
      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(15_000);
      if (response === 'partial broadcast') {
        expect(controller.get()).toMatchObject({title: 'Known title'});
        expect(controller.get().lifecycle).toBeUndefined();
      }
      await vi.advanceTimersByTimeAsync(
        response === 'failed request' ? 5000 : 15_000,
      );
      expect(controller.get().broadcastId).toBe(TRACKED.broadcastId);
      expect(persistence.writeBroadcast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(controller.get().broadcastId).toBeUndefined();
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  },
);

it('honors the remaining creation grace period after restarting', async () => {
  vi.useFakeTimers();
  const {controller, client, persistence} = setup();
  persistence.readBroadcast.mockResolvedValue({
    ...TRACKED,
    createdAt: new Date(Date.now() - 30_000).toISOString(),
  });
  vi.spyOn(client, 'broadcast').mockResolvedValue(undefined);
  vi.spyOn(client, 'stream').mockResolvedValue(undefined);
  try {
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(controller.get().broadcastId).toBe(TRACKED.broadcastId);
    expect(persistence.writeBroadcast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(persistence.writeBroadcast).toHaveBeenCalledExactlyOnceWith(null);
  } finally {
    controller.dispose();
    vi.useRealTimers();
  }
});

it('copies a recent stream’s key and server without exposing either outside the clipboard', async () => {
  const context = setup();
  const {controller, oauth, persistence, preferences, changed, log, callLog} =
    context;
  const streamId = 'recent';
  const key = 'synthetic-ingestion-value';
  const server = 'rtmp://example.test/live2';
  persistence.readStream.mockResolvedValue({
    id: streamId,
    name: '자동 생성된 키',
  });
  vi.spyOn(oauth, 'token').mockResolvedValue(ACCESS_TOKEN);
  context.fetch.mockImplementation(async () =>
    Response.json({
      items: [
        {
          id: streamId,
          cdn: {ingestionInfo: {streamName: key, ingestionAddress: server}},
        },
      ],
    }),
  );
  await controller.initialize();
  const keyReply = await controller.command({kind: 'copyStream', field: 'key'});
  const serverReply = await controller.command({
    kind: 'copyStream',
    field: 'server',
  });
  expect(keyReply.ok).toBe(true);
  expect(serverReply.ok).toBe(true);
  expect(context.writeClipboard.mock.calls).toEqual([[key], [server]]);
  expect(persistence.writeStream).not.toHaveBeenCalled();
  expect(preferences.write).not.toHaveBeenCalled();
  expect(callLog.mock.calls).toEqual(
    Array.from({length: 2}, () => [
      {operation: 'liveStreams', broadcastId: '', outcome: 'success'},
    ]),
  );
  const visible = JSON.stringify([
    keyReply,
    serverReply,
    changed.mock.calls,
    log.warn.mock.calls,
    log.error.mock.calls,
    callLog.mock.calls,
  ]);
  expect(visible).not.toContain(key);
  expect(visible).not.toContain(server);
  controller.dispose();
});

it.each([
  {signedIn: false, streamId: 'stream', reason: 'YouTube에 로그인하십시오.'},
  {signedIn: true, streamId: undefined, reason: '스트림을 선택하십시오.'},
])(
  'refuses to copy without a signed-in account and selected stream',
  async ({signedIn, streamId, reason}) => {
    const {controller, oauth, client, persistence, writeClipboard} = setup();
    vi.mocked(oauth.signedIn).mockResolvedValue(signedIn);
    persistence.readStream.mockResolvedValue({id: streamId});
    const read = vi.spyOn(client, 'streamIngestionValue');
    await controller.initialize();
    const reply = await controller.command({kind: 'copyStream', field: 'key'});
    expect(reply).toMatchObject({ok: false, reason});
    expect(read).not.toHaveBeenCalled();
    expect(writeClipboard).not.toHaveBeenCalled();
    controller.dispose();
  },
);

it('reports copy failures with diagnostics that omit the stream key', async () => {
  const {controller, client, changed, log, writeClipboard} = setup();
  const secret = 'synthetic-ingestion-value';
  const read = vi.spyOn(client, 'streamIngestionValue');
  read
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      Object.assign(new Error(secret), {code: 'ECONNRESET'}),
    )
    .mockResolvedValueOnce(secret);
  writeClipboard.mockRejectedValueOnce(new TypeError(secret));
  await controller.initialize();
  for (const reason of [
    '키를 불러올 수 없습니다.',
    '키를 불러올 수 없습니다.',
    '클립보드에 복사할 수 없습니다.',
  ]) {
    const reply = await controller.command({kind: 'copyStream', field: 'key'});
    expect(reply).toMatchObject({ok: false, reason});
    expect(JSON.stringify(reply)).not.toContain(secret);
  }
  expect(writeClipboard).toHaveBeenCalledTimes(1);
  expect(log.warn.mock.calls).toEqual([
    ['YouTube command failed (copyStream)', '키를 불러올 수 없습니다.'],
    [
      'YouTube command failed (copyStream)',
      '키를 불러올 수 없습니다. caused by ECONNRESET',
    ],
    [
      'YouTube command failed (copyStream)',
      '클립보드에 복사할 수 없습니다. caused by TypeError',
    ],
  ]);
  expect(
    JSON.stringify([changed.mock.calls, log.warn.mock.calls]),
  ).not.toContain(secret);
  controller.dispose();
});

it('keeps the regular streams and the saved selection when discovery fails', async () => {
  const {controller, client, persistence, log} = setup();
  persistence.readStream.mockResolvedValue({id: 'past', name: 'Recent stream'});
  vi.spyOn(client, 'streams').mockResolvedValue([{id: 'regular'}]);
  vi.spyOn(client, 'recentStreams').mockRejectedValue(failure());
  await controller.initialize();
  expect(await controller.command({kind: 'listStreams'})).toMatchObject({
    ok: true,
    state: {
      streams: [{id: 'regular', title: '자동 생성된 키'}],
      streamId: 'past',
      streamName: 'Recent stream',
    },
  });
  expect(persistence.writeStream).not.toHaveBeenCalled();
  expectLogged(log, 'Could not load recent YouTube streams');
  controller.dispose();
});

it('publishes the channel streams and accepts a selection before recent discovery finishes', async () => {
  const {controller, client, persistence, changed} = setup();
  persistence.readStream.mockResolvedValue({id: 'recent', name: 'Saved key'});
  const regular = {id: 'regular', title: 'My key'};
  const recent = {id: 'recent', title: '자동 생성된 키 (12월 3일 방송)'};
  const discovery =
    Promise.withResolvers<
      Awaited<ReturnType<YoutubeClient['recentStreams']>>
    >();
  vi.spyOn(client, 'streams').mockResolvedValue([
    {id: regular.id, snippet: {title: regular.title}},
  ]);
  const lookup = vi
    .spyOn(client, 'recentStreams')
    .mockReturnValue(discovery.promise);
  await controller.initialize();
  changed.mockClear();

  expect(await controller.command({kind: 'listStreams'})).toMatchObject({
    ok: true,
    state: {streams: [regular], streamId: recent.id, streamName: 'Saved key'},
  });
  expect(changed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({streams: [regular], streamName: 'Saved key'}),
  );
  await controller.command({kind: 'listStreams'});
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(
    await controller.command({kind: 'pickStream', streamId: regular.id}),
  ).toMatchObject({ok: true});

  discovery.resolve({streams: [recent], missing: 0});
  await discovery.promise;
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({streams: [regular, recent], streamId: regular.id}),
  );
  controller.dispose();
});

it('reuses recent discovery until it expires, is refreshed, or the account signs out', async () => {
  vi.useFakeTimers();
  try {
    const {controller, client, oauth} = setup();
    vi.spyOn(oauth, 'signIn').mockResolvedValue(undefined);
    vi.spyOn(client, 'streams').mockResolvedValue([{id: 'regular'}]);
    const discovery = vi.spyOn(client, 'recentStreams').mockResolvedValue({
      streams: [{id: 'recent', title: '자동 생성된 키'}],
      missing: 0,
    });
    await controller.initialize();

    await controller.command({kind: 'listStreams'});
    const expiresAt = Date.now() + 10 * 60 * 1000;
    vi.setSystemTime(expiresAt - 1);
    await controller.command({kind: 'listStreams'});
    expect(discovery).toHaveBeenCalledTimes(1);
    expect(controller.get().streams.map(({id}) => id)).toEqual([
      'regular',
      'recent',
    ]);

    vi.setSystemTime(expiresAt);
    await controller.command({kind: 'listStreams'});
    expect(discovery).toHaveBeenCalledTimes(2);

    await controller.command({kind: 'listStreams', refresh: true});
    expect(discovery).toHaveBeenCalledTimes(3);

    expect(await controller.command({kind: 'signOut'})).toMatchObject({
      ok: true,
      state: {signedIn: false, streams: []},
    });
    await controller.command({
      kind: 'signIn',
      clientId: 'client',
      clientSecret: 'secret',
    });
    await controller.command({kind: 'listStreams'});
    expect(discovery).toHaveBeenCalledTimes(4);
    controller.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it.each([true, false])(
  'publishes Google sign-in work with account success %s',
  async success => {
    const {controller, client, oauth} = setup();
    try {
      vi.spyOn(client, 'channel').mockResolvedValue(undefined);
      let finish = (): void => undefined;
      vi.spyOn(oauth, 'signIn').mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            finish = () => {
              if (success) resolve();
              else reject(new Error('Sign-in did not finish'));
            };
          }),
      );
      const pending = controller.command({
        kind: 'signIn',
        clientId: 'client',
        clientSecret: 'secret',
      });
      await vi.waitFor(() => expect(oauth.signIn).toHaveBeenCalledOnce());
      const work = controller.get().work?.signIn;
      expect(work?.phase).toBe('running');
      finish();
      const result = await pending;
      expect(result.ok).toBe(success);
      expect(result.state.work?.signIn).toEqual({
        id: work?.id,
        phase: success ? 'done' : 'failed',
      });
    } finally {
      controller.dispose();
    }
  },
);

describe('YouTube controller 방송 시작', () => {
  afterEach(() => vi.useRealTimers());

  function ready(lifeCycleStatus: string, enableMonitorStream: boolean) {
    return {
      id: 'broadcast',
      status: {lifeCycleStatus},
      contentDetails: {monitorStream: {enableMonitorStream}},
    };
  }

  async function started() {
    const context = setup();
    context.persistence.readBroadcast.mockResolvedValue({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'stream',
      bound: true,
    });
    vi.spyOn(context.client, 'stream').mockResolvedValue({
      id: 'stream',
      status: {streamStatus: 'active'},
    });
    await context.controller.initialize();
    return context;
  }

  async function waiting() {
    vi.useFakeTimers();
    const context = await started();
    const {controller, client} = context;
    vi.mocked(client.stream).mockResolvedValueOnce({
      id: 'stream',
      status: {streamStatus: 'inactive'},
    });
    vi.spyOn(client, 'broadcast').mockResolvedValue(ready('ready', true));
    vi.spyOn(client, 'transition').mockImplementation(async (_id, status) => ({
      id: 'broadcast',
      status: {lifeCycleStatus: status},
    }));
    const reply = await controller.command({
      kind: 'transitionBroadcast',
      broadcastId: 'broadcast',
      action: 'start',
    });
    expect(reply).toMatchObject({
      ok: true,
      state: {startArmed: true, signalActive: false},
    });
    expect(client.transition).not.toHaveBeenCalled();
    return context;
  }

  it('starts once through testing on the first active signal with the tab hidden', async () => {
    const {controller, client, persistence} = await waiting();
    try {
      await vi.advanceTimersByTimeAsync(4999);
      expect(client.stream).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.get()).toMatchObject({
        lifecycle: 'live',
        signalActive: true,
      });
      expect(controller.get().startArmed).toBeFalsy();
      expect(client.stream).toHaveBeenCalledTimes(2);
      expect(persistence.writeBroadcast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(30000);
      expect(
        vi.mocked(client.transition).mock.calls.map(([, status]) => status),
      ).toEqual(['testing', 'live']);
    } finally {
      controller.dispose();
    }
  });

  it('slows hidden signal checks after ten minutes and still starts on arrival', async () => {
    const {controller, client} = await waiting();
    try {
      const stream = vi.mocked(client.stream);
      stream.mockResolvedValue({
        id: 'stream',
        status: {streamStatus: 'inactive'},
      });
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(stream).toHaveBeenCalledTimes(121);
      expect(controller.get().startArmed).toBe(true);
      stream.mockResolvedValue({
        id: 'stream',
        status: {streamStatus: 'active'},
      });
      await vi.advanceTimersByTimeAsync(14999);
      expect(stream).toHaveBeenCalledTimes(121);
      expect(client.transition).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(stream).toHaveBeenCalledTimes(122);
      expect(controller.get().startArmed).toBeFalsy();
      expect(client.transition).toHaveBeenLastCalledWith('broadcast', 'live');
    } finally {
      controller.dispose();
    }
  });

  it('cancels even when an active signal arrives in an outstanding poll', async () => {
    const {controller, client} = await waiting();
    const stream =
      Promise.withResolvers<Awaited<ReturnType<typeof client.stream>>>();
    try {
      vi.mocked(client.stream).mockReturnValueOnce(stream.promise);
      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(client.stream).toHaveBeenCalledTimes(2);
      const cancel = controller.command({
        kind: 'cancelStart',
        broadcastId: 'broadcast',
      });
      stream.resolve({id: 'stream', status: {streamStatus: 'active'}});
      expect((await cancel).ok).toBe(true);
      expect(controller.get().startArmed).toBeFalsy();
      expect(client.transition).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
    }
  });

  it('keeps waiting across tab changes and ignores a stale cancellation', async () => {
    const {controller, client} = await waiting();
    try {
      controller.setBroadcastTabVisible(true);
      controller.setBroadcastTabVisible(false);
      expect(
        (await controller.command({kind: 'cancelStart', broadcastId: 'other'}))
          .ok,
      ).toBe(false);
      expect(controller.get().startArmed).toBe(true);
      await vi.advanceTimersByTimeAsync(5000);
      expect(client.transition).toHaveBeenLastCalledWith('broadcast', 'live');
    } finally {
      controller.dispose();
    }
  });

  it('reports a failed automatic transition without retrying', async () => {
    const {controller, client} = await waiting();
    try {
      vi.mocked(client.transition).mockRejectedValue(
        new Error('전환에 실패했습니다.'),
      );
      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(30000);
      expect(controller.get().startArmed).toBeFalsy();
      expect(controller.get().reason).toBe('전환에 실패했습니다.');
      expect(client.transition).toHaveBeenCalledTimes(1);
    } finally {
      controller.dispose();
    }
  });

  it.each([
    'cancelStart',
    'stop',
    'signOut',
    'deleteBroadcast',
    'dispose',
    'complete',
    'missing',
  ] as const)('disarms on %s', async exit => {
    const {controller, client, oauth} = await waiting();
    try {
      vi.spyOn(oauth, 'signOut').mockResolvedValue(undefined);
      vi.spyOn(client, 'deleteBroadcast').mockResolvedValue(undefined);
      if (exit === 'dispose') controller.dispose();
      else if (exit === 'complete' || exit === 'missing') {
        vi.mocked(client.broadcast).mockResolvedValue(
          exit === 'complete' ? ready('complete', true) : undefined,
        );
        await vi.advanceTimersByTimeAsync(10000);
      } else {
        await controller.command(
          exit === 'stop' || exit === 'signOut'
            ? {kind: exit}
            : {kind: exit, broadcastId: 'broadcast'},
        );
      }
      expect(controller.get().startArmed).toBeFalsy();
      await vi.advanceTimersByTimeAsync(30000);
      expect(client.transition).toHaveBeenCalledTimes(exit === 'stop' ? 1 : 0);
    } finally {
      controller.dispose();
    }
  });

  it('goes live through 테스트 when the broadcast keeps a preview', async () => {
    const {controller, client} = await started();
    vi.spyOn(client, 'broadcast').mockResolvedValue(ready('ready', true));
    const transition = vi
      .spyOn(client, 'transition')
      .mockImplementation(async (_id, status) => ({
        id: 'broadcast',
        status: {lifeCycleStatus: status},
      }));
    try {
      expect(await controller.command({kind: 'start'})).toMatchObject({
        ok: true,
        state: {lifecycle: 'live'},
      });
      expect(transition.mock.calls.map(([, status]) => status)).toEqual([
        'testing',
        'live',
      ]);
    } finally {
      controller.dispose();
    }
  });

  it('waits while YouTube starts the 테스트 step', async () => {
    const {controller, client} = await started();
    vi.useFakeTimers();
    vi.spyOn(client, 'broadcast')
      .mockResolvedValueOnce(ready('ready', true))
      .mockResolvedValueOnce(ready('testStarting', true))
      .mockResolvedValue(ready('testing', true));
    const transition = vi
      .spyOn(client, 'transition')
      .mockResolvedValueOnce(ready('testStarting', true))
      .mockResolvedValue(ready('live', true));
    try {
      const reply = controller.command({kind: 'start'});
      await vi.advanceTimersByTimeAsync(2000);
      expect(await reply).toMatchObject({ok: true, state: {lifecycle: 'live'}});
      expect(transition.mock.calls.map(([, status]) => status)).toEqual([
        'testing',
        'live',
      ]);
    } finally {
      controller.dispose();
    }
  });

  it('stops with a reason when the 테스트 step never begins', async () => {
    const {controller, client} = await started();
    vi.useFakeTimers();
    vi.spyOn(client, 'broadcast')
      .mockResolvedValueOnce(ready('ready', true))
      .mockResolvedValue(ready('testStarting', true));
    const transition = vi
      .spyOn(client, 'transition')
      .mockResolvedValue(ready('testStarting', true));
    try {
      const reply = controller.command({kind: 'start'});
      await vi.advanceTimersByTimeAsync(21_000);
      expect(await reply).toMatchObject({
        ok: false,
        reason: '테스트 단계로 전환되지 않았으므로 방송을 시작할 수 없습니다.',
      });
      expect(transition).toHaveBeenCalledTimes(1);
    } finally {
      controller.dispose();
    }
  });

  it('goes straight live when the broadcast has no preview', async () => {
    const {controller, client} = await started();
    vi.spyOn(client, 'broadcast').mockResolvedValue(ready('ready', false));
    const transition = vi
      .spyOn(client, 'transition')
      .mockResolvedValue(ready('live', false));
    try {
      expect((await controller.command({kind: 'start'})).ok).toBe(true);
      expect(transition.mock.calls.map(([, status]) => status)).toEqual([
        'live',
      ]);
    } finally {
      controller.dispose();
    }
  });

  it.each([
    ['live', 'done', 5000],
    ['liveStarting', 'failed', 20_000],
    ['error', 'done', 10_000],
  ] as const)(
    'settles the start job from the regular polls or deadline (%s)',
    async (lifecycle, phase, elapsed) => {
      vi.useFakeTimers();
      const {controller, client} = await started();
      const broadcast = vi
        .spyOn(client, 'broadcast')
        .mockResolvedValueOnce(ready('ready', false));
      if (lifecycle === 'error') {
        broadcast
          .mockRejectedValueOnce(new Error('Offline'))
          .mockResolvedValue(ready('live', false));
      } else {
        broadcast.mockResolvedValue(ready(lifecycle, false));
      }
      vi.spyOn(client, 'transition').mockResolvedValue(
        ready('liveStarting', false),
      );
      try {
        const reply = await controller.command({
          kind: 'transitionBroadcast',
          broadcastId: 'broadcast',
          action: 'start',
        });
        expect(reply).toMatchObject({
          ok: true,
          state: {
            lifecycle: 'liveStarting',
            work: {broadcastStart: {id: 1, phase: 'running'}},
          },
        });
        await vi.advanceTimersByTimeAsync(4999);
        expect(broadcast).toHaveBeenCalledTimes(1);
        if (lifecycle === 'error') {
          await vi.advanceTimersByTimeAsync(1);
          expect(broadcast).toHaveBeenCalledTimes(2);
          expect(controller.get().work?.broadcastStart?.phase).toBe('running');
          await vi.advanceTimersByTimeAsync(elapsed - 5000);
        } else {
          await vi.advanceTimersByTimeAsync(elapsed - 4999);
        }
        expect(controller.get().work?.broadcastStart).toEqual({id: 1, phase});
      } finally {
        controller.dispose();
      }
    },
  );

  it('polls for start and stop confirmation but skips ten hours of hidden live status checks', async () => {
    vi.useFakeTimers();
    const {controller, client} = await started();
    const stream = vi.mocked(client.stream);
    const broadcast = vi
      .spyOn(client, 'broadcast')
      .mockResolvedValueOnce(ready('ready', false))
      .mockResolvedValueOnce(ready('liveStarting', false))
      .mockResolvedValue(ready('live', false));
    vi.spyOn(client, 'transition').mockImplementation(async (_id, status) =>
      ready(status === 'live' ? 'liveStarting' : status, false),
    );
    const command = {
      kind: 'transitionBroadcast',
      broadcastId: 'broadcast',
    } as const;
    try {
      expect(
        await controller.command({...command, action: 'start'}),
      ).toMatchObject({
        ok: true,
        state: {work: {broadcastStart: {phase: 'running'}}},
      });
      await vi.advanceTimersByTimeAsync(5000);
      expect(broadcast).toHaveBeenCalledTimes(2);
      expect(controller.get().work?.broadcastStart?.phase).toBe('running');
      await vi.advanceTimersByTimeAsync(5000);
      expect(broadcast).toHaveBeenCalledTimes(3);
      expect(controller.get().work?.broadcastStart?.phase).toBe('done');
      const streamReads = stream.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10 * 60 * 60 * 1000);
      expect(broadcast).toHaveBeenCalledTimes(3);
      expect(stream).toHaveBeenCalledTimes(streamReads);

      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(broadcast).toHaveBeenCalledTimes(4);
      expect(stream).toHaveBeenCalledTimes(streamReads + 1);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(broadcast).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(1);
      expect(broadcast).toHaveBeenCalledTimes(5);
      expect(stream).toHaveBeenCalledTimes(streamReads + 2);

      controller.setBroadcastTabVisible(false);
      expect(
        await controller.command({...command, action: 'stop'}),
      ).toMatchObject({
        ok: true,
        state: {work: {broadcastStop: {phase: 'running'}}},
      });
      await vi.advanceTimersByTimeAsync(5000);
      expect(broadcast).toHaveBeenCalledTimes(6);
      expect(controller.get().work?.broadcastStop?.phase).toBe('running');
      broadcast.mockResolvedValue(ready('complete', false));
      await vi.advanceTimersByTimeAsync(5000);
      expect(broadcast).toHaveBeenCalledTimes(7);
      expect(controller.get().work?.broadcastStop?.phase).toBe('done');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(broadcast).toHaveBeenCalledTimes(7);
      expect(stream).toHaveBeenCalledTimes(streamReads + 2);
    } finally {
      controller.dispose();
    }
  });

  it('accepts stop before the first confirmation poll and waits for complete', async () => {
    vi.useFakeTimers();
    const {controller, client, persistence} = await started();
    const broadcast = vi
      .spyOn(client, 'broadcast')
      .mockResolvedValueOnce(ready('ready', false))
      .mockResolvedValueOnce(ready('live', false))
      .mockResolvedValue(ready('complete', false));
    const transition = vi
      .spyOn(client, 'transition')
      .mockImplementation(async (_id, status) => ready(status, false));
    try {
      expect(
        await controller.command({
          kind: 'transitionBroadcast',
          broadcastId: 'broadcast',
          action: 'start',
        }),
      ).toMatchObject({
        ok: true,
        state: {work: {broadcastStart: {phase: 'running'}}},
      });
      expect(
        await controller.command({
          kind: 'transitionBroadcast',
          broadcastId: 'broadcast',
          action: 'stop',
        }),
      ).toMatchObject({
        ok: true,
        state: {
          lifecycle: 'complete',
          work: {broadcastStop: {phase: 'running'}},
        },
      });
      expect(transition.mock.calls.map(([, status]) => status)).toEqual([
        'live',
        'complete',
      ]);
      expect(broadcast).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(5000);
      expect(controller.get()).toMatchObject({
        lifecycle: 'complete',
        work: {broadcastStop: {phase: 'running'}},
      });
      await vi.advanceTimersByTimeAsync(4999);
      expect(broadcast).toHaveBeenCalledTimes(2);
      expect(controller.get().work?.broadcastStop?.phase).toBe('running');
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.get().work?.broadcastStop?.phase).toBe('done');
      await vi.advanceTimersByTimeAsync(20_000);
      expect(broadcast).toHaveBeenCalledTimes(3);
      expect(persistence.writeBroadcast).toHaveBeenCalledExactlyOnceWith(null);
    } finally {
      controller.dispose();
    }
  });
});

describe('YouTube controller 방송 생성', () => {
  afterEach(() => vi.useRealTimers());

  const settings = {
    title: '예배',
    description: '',
    privacy: 'private',
    category: '29',
    madeForKids: false,
    latency: 'normal',
    autoStart: false,
    autoStop: false,
    dvr: false,
    scheduleTime: '2026-12-03T09:00:00Z',
  } as const;

  it('publishes each verified Studio row while the browser is still closing', async () => {
    const closing = Promise.withResolvers<StudioSettingsResult>();
    const completed = {
      chat: {status: 'off'},
      comments: {status: 'failed', step: 'comments'},
      replay: {status: 'off'},
    } as const;
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi
        .fn<StudioBrowser['applySettings']>()
        .mockReturnValue(closing.promise),
    };
    const {controller, client, persistence, preferences, changed} =
      setup(studio);
    preferences.read.mockResolvedValue({
      ...settings,
      thumbnail: {name: 'cover.jpg', mime: 'image/jpeg', data: '/9j/4AAA'},
    });
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
    vi.spyOn(client, 'bind').mockResolvedValue({id: 'new'});
    vi.spyOn(client, 'setCategory').mockResolvedValue();
    vi.spyOn(client, 'updateLicense').mockResolvedValue();
    vi.spyOn(client, 'setThumbnail').mockResolvedValue();
    try {
      await controller.initialize();
      expect(
        await controller.command({
          kind: 'create',
          serviceId: 'service',
          settings,
        }),
      ).toMatchObject({ok: true});
      const [target, , run] = studio.applySettings.mock.calls[0] ?? [];
      if (!run?.result || !run.progress || !run.timeline) {
        throw new Error('Missing Studio run callbacks or timeline');
      }
      expect(await target).toBe('new');
      expect(run.timeline.snapshot().steps.map(([step]) => step)).toEqual(
        expect.arrayContaining([
          'readStream',
          'insert',
          'broadcast exists',
          'readServiceName',
          'writeBroadcast',
          'bind',
          'setCategory',
          'updateLicense',
          'API writes done',
        ]),
      );

      run.result('studioReplay', completed.replay);
      expect(changed).toHaveBeenLastCalledWith(
        expect.objectContaining({
          studioReplay: completed.replay,
          studioChat: {status: 'pending', step: 'browser'},
          studioComments: {status: 'pending', step: 'browser'},
        }),
      );
      changed.mockClear();
      run.progress('studioReplay', 'reload');
      expect(changed).not.toHaveBeenCalled();

      run.result('studioChat', completed.chat);
      expect(changed).toHaveBeenLastCalledWith(
        expect.objectContaining({
          studioReplay: completed.replay,
          studioChat: completed.chat,
          studioComments: {status: 'pending', step: 'browser'},
        }),
      );
      run.result('studioComments', completed.comments);
      expect(changed).toHaveBeenLastCalledWith(
        expect.objectContaining({
          studioReplay: completed.replay,
          studioChat: completed.chat,
          studioComments: completed.comments,
        }),
      );
      await controller.flushBroadcastWrites();
      const persisted = persistence.writeBroadcast.mock.lastCall?.[0]?.studio;
      expect(persisted).toMatchObject({
        broadcastId: 'new',
        studioChat: {status: 'off'},
        studioReplay: {status: 'off'},
      });
      expect(persisted?.studioChat?.verifiedAt).toBeTypeOf('string');
      expect(persisted?.studioReplay?.verifiedAt).toBeTypeOf('string');
      expect(persisted?.studioComments).toBeUndefined();
    } finally {
      controller.dispose();
      closing.resolve(completed);
    }
  });

  it.each(['none', 'category', 'bind', 'license', 'thumbnail'] as const)(
    'starts Studio and the thumbnail after the API writes settle with %s failure',
    async failed => {
      vi.useFakeTimers();
      const events: string[] = [];
      const closing = Promise.withResolvers<undefined>();
      const upload = Promise.withResolvers<undefined>();
      const replaySave = Promise.withResolvers<undefined>();
      const replayRead = Promise.withResolvers<undefined>();
      const dialogVerify = Promise.withResolvers<undefined>();
      const page = {
        navigate: vi.fn<StudioPage['navigate']>(async () => {
          events.push('navigate');
        }),
        reload: vi.fn<StudioPage['reload']>(async () => {
          events.push('reload');
        }),
        act: vi.fn<StudioPage['act']>(async (action, _signal, context) => {
          if (action === 'save') events.push('dialog click');
          if (action === 'enableReplay') {
            events.push('replay click');
            return {
              document: 1,
              state: 'done',
              // NOTE(0913vision): Studio tests cover the wait. This test gates the save and read-back promises.
              clickedAt: performance.timeOrigin + performance.now() - 10_000,
            };
          }
          if (action === 'saveReplay') {
            events.push('replay save');
            await replaySave.promise;
          }
          if (action === 'read' && events.includes('dialog click')) {
            await dialogVerify.promise;
            events.push('dialog verified');
            return {document: 1, state: 'off'};
          }
          const reloaded = context?.previousDocument !== undefined;
          if (action === 'readReplay' && reloaded) {
            await replayRead.promise;
            events.push('replay verified');
          }
          return {
            document: reloaded ? 2 : 1,
            state:
              action === 'readComments'
                ? 'on'
                : action === 'readReplay'
                  ? reloaded
                    ? 'on'
                    : 'off'
                  : action === 'read'
                    ? 'on'
                    : 'done',
          };
        }),
      };
      const studio = {
        checkAccount: vi
          .fn<StudioBrowser['checkAccount']>()
          .mockResolvedValue('signed-in'),
        signIn: vi.fn<StudioBrowser['signIn']>(),
        signOut: vi.fn<StudioBrowser['signOut']>(),
        applySettings: vi.fn<StudioBrowser['applySettings']>(
          async (target, settings, run) => {
            if (settings === 'read' || !run?.apiSetupDone || !run.signal) {
              throw new Error('Missing Studio setup gates');
            }
            expect(await target).toBe('new');
            await run.apiSetupDone;
            const result = await applyStudioSettings(page, run.signal, {
              ...settings,
              result: run.result,
              timeline: run.timeline,
            });
            await closing.promise;
            return result;
          },
        ),
      };
      const {controller, client, preferences, persistence, log} = setup(studio);
      const trackingWrite = Promise.withResolvers<undefined>();
      persistence.writeBroadcast.mockReturnValueOnce(trackingWrite.promise);
      preferences.read.mockResolvedValue({
        thumbnail: {name: 'cover.jpg', mime: 'image/jpeg', data: '/9j/4AAA'},
      });
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
      const bind = Promise.withResolvers<{id: string}>();
      vi.spyOn(client, 'bind').mockImplementation(() => {
        events.push('bind');
        return bind.promise;
      });
      const category = Promise.withResolvers<undefined>();
      vi.spyOn(client, 'setCategory').mockImplementation(() => {
        events.push('category');
        return category.promise;
      });
      const license = Promise.withResolvers<undefined>();
      vi.spyOn(client, 'updateLicense').mockImplementation(() => {
        events.push('license');
        return license.promise;
      });
      const setThumbnail = vi
        .spyOn(client, 'setThumbnail')
        .mockImplementation(() => {
          events.push('thumbnail');
          return upload.promise;
        });
      const expectRunning = () =>
        expect(controller.get().work?.broadcastSetup?.phase).toBe('running');
      const changesReplay = failed !== 'none' && failed !== 'thumbnail';
      try {
        await controller.initialize();
        const create = controller.command({
          kind: 'create',
          serviceId: 'service',
          settings: {...settings, unlistReplay: changesReplay},
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(events).toEqual([]);
        trackingWrite.resolve(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(events).toEqual(['bind', 'category']);
        if (failed === 'bind') bind.reject(failure());
        else bind.resolve({id: 'new'});
        if (failed === 'category') category.reject(failure());
        else category.resolve(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(events).toEqual(['bind', 'category', 'license']);
        if (failed === 'license') license.reject(failure());
        else license.resolve(undefined);
        expect(await create).toMatchObject({ok: failed !== 'bind'});
        await vi.advanceTimersByTimeAsync(0);
        expect(events.slice(-3).sort()).toEqual([
          'dialog click',
          'navigate',
          'thumbnail',
        ]);
        expect(events.indexOf('thumbnail')).toBeLessThan(
          events.indexOf('dialog click'),
        );
        expect(setThumbnail).toHaveBeenCalledOnce();
        expectRunning();
        const timeline = studio.applySettings.mock.lastCall?.[2]?.timeline;
        if (!timeline) throw new Error('Missing Studio timeline');
        const steps = timeline.snapshot().steps.map(([step]) => step);
        expect(steps.indexOf('API writes done')).toBeGreaterThan(
          steps.indexOf('updateLicense'),
        );
        expect(steps.indexOf('API writes done')).toBeLessThan(
          steps.indexOf('dialog.navigate'),
        );

        dialogVerify.resolve(undefined);
        await vi.advanceTimersByTimeAsync(0);
        if (changesReplay) {
          expect(events.slice(-3)).toEqual([
            'dialog verified',
            'replay click',
            'replay save',
          ]);
          expect(page.reload).not.toHaveBeenCalled();
          replaySave.resolve(undefined);
          await vi.advanceTimersByTimeAsync(0);
          expect(events.at(-1)).toBe('reload');
          replayRead.resolve(undefined);
          await vi.advanceTimersByTimeAsync(0);
          expect(events.at(-1)).toBe('replay verified');
        } else {
          expect(events.at(-1)).toBe('dialog verified');
          expect(page.reload).not.toHaveBeenCalled();
        }
        expectRunning();
        if (failed === 'thumbnail') {
          upload.reject(failure());
          await vi.advanceTimersByTimeAsync(0);
          expectRunning();
          closing.resolve(undefined);
          await vi.advanceTimersByTimeAsync(0);
          expect(log.warn).toHaveBeenCalledWith(
            'Could not set the YouTube thumbnail',
            expect.anything(),
          );
          expect(controller.get().reason).toBe(
            '방송은 만들었지만 미리보기 이미지를 YouTube에 넣을 수 없습니다.',
          );
        } else {
          closing.resolve(undefined);
          await vi.advanceTimersByTimeAsync(0);
          expectRunning();
          upload.resolve(undefined);
          await vi.advanceTimersByTimeAsync(0);
        }
        expect(controller.get().work?.broadcastSetup?.phase).toBe(
          failed === 'none' ? 'done' : 'failed',
        );
        expect(controller.get()).toMatchObject({
          studioChat: {status: 'off'},
          studioComments: {status: 'on'},
          studioReplay: {status: changesReplay ? 'on' : 'off'},
        });
        expect(timeline.snapshot().steps.map(([step]) => step)).toContain(
          'setThumbnail',
        );
      } finally {
        trackingWrite.resolve(undefined);
        bind.resolve({id: 'new'});
        category.resolve(undefined);
        license.resolve(undefined);
        dialogVerify.resolve(undefined);
        replaySave.resolve(undefined);
        replayRead.resolve(undefined);
        upload.resolve(undefined);
        closing.resolve(undefined);
        controller.dispose();
      }
    },
  );

  it.each(['failure', 'abort', 'signed-out'] as const)(
    'finishes the thumbnail when Studio ends with %s before saving',
    async outcome => {
      vi.useFakeTimers();
      const result = Promise.withResolvers<StudioSettingsResult>();
      const studio = {
        checkAccount: vi
          .fn<StudioBrowser['checkAccount']>()
          .mockResolvedValue('signed-in'),
        signIn: vi.fn<StudioBrowser['signIn']>(),
        signOut: vi.fn<StudioBrowser['signOut']>(),
        applySettings: vi.fn<StudioBrowser['applySettings']>(
          async (_target, _settings, run) => {
            const signal = run?.signal;
            signal?.addEventListener(
              'abort',
              () => result.reject(signal.reason),
              {once: true},
            );
            return result.promise;
          },
        ),
      };
      const {controller, client, preferences} = setup(studio);
      const thumbnail = {
        name: 'cover.jpg',
        mime: 'image/jpeg',
        data: '/9j/4AAA',
      } as const;
      preferences.read.mockResolvedValue({thumbnail});
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
      vi.spyOn(client, 'bind').mockResolvedValue({id: 'new'});
      vi.spyOn(client, 'setCategory').mockResolvedValue();
      vi.spyOn(client, 'updateLicense').mockResolvedValue();
      const upload = Promise.withResolvers<undefined>();
      const setThumbnail = vi
        .spyOn(client, 'setThumbnail')
        .mockReturnValue(upload.promise);
      const signedOut = {status: 'signed-out'} as const;
      try {
        await controller.initialize();
        expect(
          await controller.command({
            kind: 'create',
            serviceId: 'service',
            settings,
          }),
        ).toMatchObject({ok: true});
        expect(setThumbnail).toHaveBeenCalledExactlyOnceWith('new', thumbnail);
        if (outcome === 'failure') {
          result.reject(failure());
        } else if (outcome === 'abort') {
          result.reject(new DOMException('Studio aborted', 'AbortError'));
        } else {
          result.resolve({
            chat: signedOut,
            comments: signedOut,
            replay: signedOut,
          });
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(setThumbnail).toHaveBeenCalledExactlyOnceWith('new', thumbnail);
        expect(controller.get().work?.broadcastSetup?.phase).toBe('running');
        upload.resolve(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(controller.get().work?.broadcastSetup?.phase).toBe('failed');
      } finally {
        controller.dispose();
        upload.resolve(undefined);
      }
    },
  );

  it('starts the thumbnail alongside the API writes when Studio is off', async () => {
    const {controller, client, preferences} = setup();
    const thumbnail = {
      name: 'cover.jpg',
      mime: 'image/jpeg',
      data: '/9j/4AAA',
    } as const;
    preferences.read.mockResolvedValue({thumbnail});
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
    vi.spyOn(client, 'bind').mockResolvedValue({id: 'new'});
    const category = Promise.withResolvers<undefined>();
    vi.spyOn(client, 'setCategory').mockReturnValue(category.promise);
    const license = vi.spyOn(client, 'updateLicense').mockResolvedValue();
    const thumbnailStarted = Promise.withResolvers<string>();
    vi.spyOn(client, 'setThumbnail').mockImplementation(async id => {
      thumbnailStarted.resolve(id);
    });
    try {
      await controller.initialize();
      const create = controller.command({
        kind: 'create',
        serviceId: 'service',
        settings,
      });
      expect(await thumbnailStarted.promise).toBe('new');
      expect(license).not.toHaveBeenCalled();
      expect(controller.get().work?.broadcastSetup?.phase).toBe('running');
      category.resolve(undefined);
      expect(await create).toMatchObject({
        ok: true,
        state: {work: {broadcastSetup: {phase: 'done'}}},
      });
    } finally {
      category.resolve(undefined);
      controller.dispose();
    }
  });

  it.each(['delete', 'sign out', 'dispose'] as const)(
    'ends setup immediately while the thumbnail is uploading on %s',
    async action => {
      vi.useFakeTimers();
      const studioResult = Promise.withResolvers<StudioSettingsResult>();
      const studio = {
        checkAccount: vi
          .fn<StudioBrowser['checkAccount']>()
          .mockResolvedValue('signed-in'),
        signIn: vi.fn<StudioBrowser['signIn']>(),
        signOut: vi.fn<StudioBrowser['signOut']>(),
        applySettings: vi
          .fn<StudioBrowser['applySettings']>()
          .mockReturnValue(studioResult.promise),
      };
      const {controller, client, oauth, preferences, persistence, log} =
        setup(studio);
      preferences.read.mockResolvedValue({
        thumbnail: {name: 'cover.jpg', mime: 'image/jpeg', data: '/9j/4AAA'},
      });
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
      vi.spyOn(client, 'bind').mockResolvedValue({id: 'new'});
      vi.spyOn(client, 'setCategory').mockResolvedValue();
      vi.spyOn(client, 'updateLicense').mockResolvedValue();
      vi.spyOn(client, 'broadcast').mockResolvedValue({
        id: 'new',
        status: {lifeCycleStatus: 'ready'},
      });
      vi.spyOn(client, 'deleteBroadcast').mockResolvedValue();
      const thumbnail = Promise.withResolvers<undefined>();
      const setThumbnail = vi
        .spyOn(client, 'setThumbnail')
        .mockReturnValue(thumbnail.promise);
      const finishCancellation = Promise.withResolvers<undefined>();
      const failed = {status: 'failed', step: 'save'} as const;
      const result = {chat: failed, comments: failed, replay: failed};
      try {
        await controller.initialize();
        expect(
          await controller.command({
            kind: 'create',
            serviceId: 'service',
            settings,
          }),
        ).toMatchObject({
          ok: true,
          state: {work: {broadcastSetup: {phase: 'running'}}},
        });
        expect(setThumbnail).toHaveBeenCalledOnce();
        persistence.writeBroadcast.mockReturnValueOnce(
          finishCancellation.promise,
        );
        vi.spyOn(oauth, 'signOut').mockReturnValue(finishCancellation.promise);
        let cancel: Promise<unknown> | undefined;
        if (action === 'delete') {
          cancel = controller.command({
            kind: 'deleteBroadcast',
            broadcastId: 'new',
          });
        } else if (action === 'sign out') {
          cancel = controller.command({kind: 'signOut'});
        } else {
          controller.dispose();
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(studio.applySettings.mock.lastCall?.[2]?.signal?.aborted).toBe(
          true,
        );
        expect(controller.get().work?.broadcastSetup?.phase).toBe('done');
        studioResult.resolve(result);
        thumbnail.resolve(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(setThumbnail).toHaveBeenCalledOnce();
        expect(controller.get().work?.broadcastSetup?.phase).toBe('done');
        expect(controller.get().reason).toBeUndefined();
        expect(controller.get().studioChat).toBeUndefined();
        expect(log.warn).not.toHaveBeenCalled();
        finishCancellation.resolve(undefined);
        if (cancel) await expect(cancel).resolves.toMatchObject({ok: true});
      } finally {
        finishCancellation.resolve(undefined);
        thumbnail.resolve(undefined);
        studioResult.resolve(result);
        controller.dispose();
      }
    },
  );

  it('uploads the replaced broadcast thumbnail without touching the new setup on failure', async () => {
    vi.useFakeTimers();
    const firstStudio = Promise.withResolvers<StudioSettingsResult>();
    const nextStudio = Promise.withResolvers<StudioSettingsResult>();
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi
        .fn<StudioBrowser['applySettings']>()
        .mockReturnValueOnce(firstStudio.promise)
        .mockReturnValueOnce(nextStudio.promise),
    };
    const {controller, client, preferences, log} = setup(studio);
    const thumbnail = {
      name: 'cover.jpg',
      mime: 'image/jpeg',
      data: '/9j/4AAA',
    } as const;
    preferences.read.mockResolvedValue({thumbnail});
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create')
      .mockResolvedValueOnce({id: 'first'})
      .mockResolvedValueOnce({id: 'next'});
    vi.spyOn(client, 'bind').mockImplementation(async id => ({id}));
    vi.spyOn(client, 'setCategory')
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(failure());
    vi.spyOn(client, 'updateLicense').mockResolvedValue();
    const firstUpload = Promise.withResolvers<undefined>();
    const setThumbnail = vi
      .spyOn(client, 'setThumbnail')
      .mockReturnValueOnce(firstUpload.promise)
      .mockResolvedValueOnce();
    const completed = {
      chat: {status: 'off'},
      comments: {status: 'on'},
      replay: {status: 'off'},
    } as const;
    const create = {kind: 'create', serviceId: 'service', settings} as const;
    try {
      await controller.initialize();
      expect(await controller.command(create)).toMatchObject({
        ok: true,
        state: {broadcastId: 'first'},
      });
      expect(setThumbnail).toHaveBeenCalledExactlyOnceWith('first', thumbnail);
      const firstWork = controller.get().work?.broadcastSetup;
      expect(await controller.command(create)).toMatchObject({
        ok: true,
        state: {broadcastId: 'next'},
      });
      const nextWork = controller.get().work?.broadcastSetup;
      expect(studio.applySettings.mock.calls[0]?.[2]?.signal?.aborted).toBe(
        true,
      );
      expect(nextWork).toMatchObject({phase: 'running'});
      expect(nextWork?.id).not.toBe(firstWork?.id);
      expect(setThumbnail.mock.calls).toEqual([
        ['first', thumbnail],
        ['next', thumbnail],
      ]);
      firstStudio.resolve(completed);
      firstUpload.reject(failure());
      await vi.advanceTimersByTimeAsync(0);
      expect(log.warn).toHaveBeenCalledWith(
        'Could not set the YouTube thumbnail',
        expect.anything(),
      );
      expect(controller.get()).toMatchObject({
        work: {broadcastSetup: nextWork},
        reason: '방송은 만들었지만 카테고리를 YouTube에 넣을 수 없습니다.',
        studioChat: {status: 'pending', step: 'browser'},
      });
      nextStudio.resolve(completed);
      await vi.advanceTimersByTimeAsync(0);
      expect(setThumbnail).toHaveBeenLastCalledWith('next', thumbnail);
      expect(controller.get().work?.broadcastSetup).toMatchObject({
        id: nextWork?.id,
        phase: 'failed',
      });
    } finally {
      firstUpload.resolve(undefined);
      firstStudio.resolve(completed);
      nextStudio.resolve(completed);
      controller.dispose();
    }
  });

  it('ignores empty polls during creation grace and cancels Studio if the broadcast disappears', async () => {
    vi.useFakeTimers();
    const pendingStudio = Promise.withResolvers<StudioSettingsResult>();
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi
        .fn<StudioBrowser['applySettings']>()
        .mockReturnValue(pendingStudio.promise),
    };
    const {controller, client, persistence} = setup(studio);
    const read = vi.spyOn(client, 'broadcast').mockResolvedValue(undefined);
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockResolvedValue({id: 'new'});
    vi.spyOn(client, 'bind').mockResolvedValue({id: 'new'});
    vi.spyOn(client, 'setCategory').mockResolvedValue();
    vi.spyOn(client, 'updateLicense').mockResolvedValue();
    try {
      await controller.initialize();
      controller.setBroadcastTabVisible(true);
      const createdAt = new Date().toISOString();
      expect(
        await controller.command({
          kind: 'create',
          serviceId: 'service',
          settings,
        }),
      ).toMatchObject({ok: true});
      const signal = studio.applySettings.mock.calls[0]?.[2]?.signal;
      expect(signal?.aborted).toBe(false);
      expect(persistence.writeBroadcast).toHaveBeenLastCalledWith({
        ...TRACKED,
        broadcastId: 'new',
        createdAt,
      });
      await vi.advanceTimersByTimeAsync(59_999);
      expect(read).toHaveBeenCalledTimes(11);
      expect(controller.get().broadcastId).toBe('new');
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.get().broadcastId).toBe('new');
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(persistence.writeBroadcast).toHaveBeenLastCalledWith(null);
      expect(controller.get().broadcastId).toBeUndefined();
      expect(controller.get().studioChat).toBeUndefined();
      expect(signal?.aborted).toBe(true);
    } finally {
      controller.dispose();
      pendingStudio.resolve({
        chat: {status: 'off'},
        comments: {status: 'on'},
        replay: {status: 'off'},
      });
    }
  });

  it.each([
    ['other', 'Service B', 'created'],
    ['other', 'Service B', 'ready'],
    ['other', 'Service B', undefined],
    ['other', 'Service B', 'complete'],
    ['service', 'Service A', 'ready'],
  ] as const)(
    'creates a broadcast for %s (%s) when the tracked broadcast has lifecycle %s',
    async (serviceId, serviceName, lifecycle) => {
      vi.useFakeTimers();
      const {controller, client, persistence, log} = setup();
      persistence.readBroadcast.mockResolvedValue(TRACKED);
      const broadcast = vi.spyOn(client, 'broadcast').mockResolvedValue({
        id: TRACKED.broadcastId,
        ...(lifecycle === undefined
          ? {}
          : {status: {lifeCycleStatus: lifecycle}}),
      });
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      vi.spyOn(client, 'create').mockResolvedValue({id: 'replacement'});
      vi.spyOn(client, 'bind').mockResolvedValue({id: 'replacement'});
      vi.spyOn(client, 'setCategory').mockResolvedValue();
      vi.spyOn(client, 'updateLicense').mockResolvedValue();
      const transition = vi.spyOn(client, 'transition');
      const remove = vi.spyOn(client, 'deleteBroadcast');
      try {
        await controller.initialize();
        controller.setBroadcastTabVisible(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(controller.get()).toMatchObject({serviceName: 'Service A'});
        const createdAt = new Date().toISOString();
        expect(
          await controller.command({
            kind: 'create',
            serviceId,
            settings,
          }),
        ).toMatchObject({
          ok: true,
          state: {
            broadcastId: 'replacement',
            serviceId,
            serviceName,
          },
        });
        expect(persistence.writeBroadcast).toHaveBeenLastCalledWith({
          broadcastId: 'replacement',
          serviceId,
          streamId: 'stream',
          bound: true,
          createdAt,
        });
        if (lifecycle !== 'complete') {
          expect(log.info).toHaveBeenCalledExactlyOnceWith(
            'Replaced the tracked YouTube broadcast',
            {
              previous: {
                broadcastId: 'broadcast',
                serviceId: 'service',
                serviceName: 'Service A',
              },
              current: {
                broadcastId: 'replacement',
                serviceId,
                serviceName,
              },
            },
          );
        }
        expect(broadcast).toHaveBeenCalledExactlyOnceWith(TRACKED.broadcastId);
        expect(transition).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
      } finally {
        controller.dispose();
      }
    },
  );

  it.each([
    ['other', 'testStarting'],
    ['other', 'testing'],
    ['other', 'liveStarting'],
    ['other', 'live'],
    ['service', 'live'],
  ] as const)(
    'refuses to create a broadcast for %s with the tracked lifecycle %s',
    async (serviceId, lifecycle) => {
      vi.useFakeTimers();
      const {controller, client, persistence} = setup();
      persistence.readBroadcast.mockResolvedValue(TRACKED);
      vi.spyOn(client, 'broadcast').mockResolvedValue({
        id: TRACKED.broadcastId,
        status: {lifeCycleStatus: lifecycle},
      });
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      const create = vi.spyOn(client, 'create');
      try {
        await controller.initialize();
        controller.setBroadcastTabVisible(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(
          await controller.command({
            kind: 'create',
            serviceId,
            settings,
          }),
        ).toMatchObject({
          ok: false,
          state: {broadcastId: TRACKED.broadcastId, serviceName: 'Service A'},
        });
        expect(create).not.toHaveBeenCalled();
        expect(persistence.writeBroadcast).not.toHaveBeenCalled();
      } finally {
        controller.dispose();
      }
    },
  );

  it.each(['start', 'stop'] as const)(
    'refuses to replace another service broadcast while %s confirmation is pending',
    async action => {
      vi.useFakeTimers();
      const {controller, client, persistence} = setup();
      persistence.readBroadcast.mockResolvedValue(TRACKED);
      const status = (lifeCycleStatus: string) => ({
        id: TRACKED.broadcastId,
        status: {lifeCycleStatus},
      });
      const broadcast = vi
        .spyOn(client, 'broadcast')
        .mockResolvedValue(status(action === 'start' ? 'ready' : 'live'));
      vi.spyOn(client, 'stream').mockResolvedValue({
        id: 'stream',
        status: {streamStatus: 'active'},
      });
      const transition = vi
        .spyOn(client, 'transition')
        .mockResolvedValue(
          status(action === 'start' ? 'liveStarting' : 'complete'),
        );
      const create = vi.spyOn(client, 'create');
      try {
        await controller.initialize();
        controller.setBroadcastTabVisible(true);
        await vi.advanceTimersByTimeAsync(0);
        controller.setBroadcastTabVisible(false);
        expect(
          await controller.command({
            kind: 'transitionBroadcast',
            broadcastId: TRACKED.broadcastId,
            action,
          }),
        ).toMatchObject({ok: true});
        await vi.advanceTimersByTimeAsync(5000);
        expect(broadcast).toHaveBeenCalled();
        expect(controller.get().lifecycle).toBe(
          action === 'start' ? 'ready' : 'complete',
        );
        expect(
          await controller.command({
            kind: 'transitionBroadcast',
            broadcastId: 'outdated',
            action,
          }),
        ).toMatchObject({ok: false});
        expect(
          await controller.command({
            kind: 'create',
            serviceId: 'other',
            settings,
          }),
        ).toMatchObject({
          ok: false,
          state: {broadcastId: TRACKED.broadcastId, serviceName: 'Service A'},
        });
        expect(create).not.toHaveBeenCalled();
        expect(transition).toHaveBeenCalledTimes(1);
      } finally {
        controller.dispose();
      }
    },
  );

  it('keeps the previous service broadcast if insertion fails', async () => {
    vi.useFakeTimers();
    const {controller, client, persistence, log} = setup();
    persistence.readBroadcast.mockResolvedValue(TRACKED);
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockRejectedValue(failure());
    try {
      await controller.initialize();
      expect(
        await controller.command({
          kind: 'create',
          serviceId: 'other',
          settings,
        }),
      ).toMatchObject({
        ok: false,
        state: {
          broadcastId: TRACKED.broadcastId,
          serviceId: TRACKED.serviceId,
          serviceName: 'Service A',
        },
      });
      expect(persistence.writeBroadcast).not.toHaveBeenCalled();
      expect(log.info).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
    }
  });

  it.each([
    ['app stop', false],
    ['app stop', true],
    ['Studio or encoder stop', false],
    ['Studio or encoder stop', true],
  ] as const)(
    'creates another broadcast after %s with Studio settled: %s',
    async (stop, settled) => {
      vi.useFakeTimers();
      const completed = {
        chat: {status: 'off'},
        comments: {status: 'on'},
        replay: {status: 'off'},
      } as const;
      const firstStudio = Promise.withResolvers<StudioSettingsResult>();
      const studio = {
        checkAccount: vi
          .fn<StudioBrowser['checkAccount']>()
          .mockResolvedValue('signed-in'),
        signIn: vi.fn<StudioBrowser['signIn']>(),
        signOut: vi.fn<StudioBrowser['signOut']>(),
        applySettings: vi
          .fn<StudioBrowser['applySettings']>()
          .mockReturnValueOnce(firstStudio.promise)
          .mockResolvedValue(completed),
      };
      const {controller, client, persistence} = setup(studio);
      const create = {kind: 'create', serviceId: 'service', settings} as const;
      vi.spyOn(client, 'stream').mockResolvedValue({
        id: 'stream',
        status: {streamStatus: 'active'},
      });
      const insert = vi
        .spyOn(client, 'create')
        .mockResolvedValueOnce({id: 'first'})
        .mockResolvedValueOnce({id: 'second'});
      const bind = vi
        .spyOn(client, 'bind')
        .mockImplementation(async id => ({id}));
      vi.spyOn(client, 'setCategory').mockResolvedValue();
      vi.spyOn(client, 'updateLicense').mockResolvedValue();
      vi.spyOn(client, 'transition').mockImplementation(async (id, status) => ({
        id,
        status: {lifeCycleStatus: status},
      }));
      const read = vi
        .spyOn(client, 'broadcast')
        .mockResolvedValue({id: 'first', status: {lifeCycleStatus: 'ready'}});
      await controller.initialize();
      try {
        const first = controller.command(create);
        await vi.advanceTimersByTimeAsync(0);
        expect(
          studio.applySettings.mock.invocationCallOrder[0] ?? Infinity,
        ).toBeLessThan(insert.mock.invocationCallOrder[0] ?? 0);
        expect(controller.get().studioChat).toEqual({
          status: 'pending',
          step: 'browser',
        });
        if (settled) {
          firstStudio.resolve(completed);
          await vi.advanceTimersByTimeAsync(0);
          expect(controller.get().studioChat).toEqual({status: 'off'});
        }
        const start = controller.command({
          kind: 'transitionBroadcast',
          broadcastId: 'first',
          action: 'start',
        });
        expect(await start).toMatchObject({
          ok: true,
          state: {lifecycle: 'live'},
        });
        expect(await first).toMatchObject({ok: true});
        expect(await controller.command(create)).toMatchObject({ok: false});
        if (stop === 'app stop') {
          expect(
            await controller.command({
              kind: 'transitionBroadcast',
              broadcastId: 'first',
              action: 'stop',
            }),
          ).toMatchObject({ok: true});
        } else {
          read.mockResolvedValue({
            id: 'first',
            status: {lifeCycleStatus: 'complete'},
          });
          await vi.advanceTimersByTimeAsync(5000);
        }
        expect(controller.get().lifecycle).toBe('complete');
        expect(studio.applySettings.mock.calls[0]?.[2]?.signal?.aborted).toBe(
          !settled,
        );
        const createdAt = new Date().toISOString();
        expect(await controller.command(create)).toMatchObject({
          ok: true,
          state: {broadcastId: 'second'},
        });
        firstStudio.resolve({...completed, chat: {status: 'signed-out'}});
        await vi.advanceTimersByTimeAsync(0);
        expect(bind.mock.calls).toEqual([
          ['first', 'stream'],
          ['second', 'stream'],
        ]);
        expect(persistence.writeBroadcast).toHaveBeenLastCalledWith(
          expect.objectContaining({
            ...TRACKED,
            broadcastId: 'second',
            createdAt,
          }),
        );
        expect(controller.get()).toMatchObject({
          broadcastId: 'second',
          lifecycle: 'created',
          studioChat: {status: 'off'},
        });
      } finally {
        firstStudio.resolve(completed);
        controller.dispose();
      }
    },
  );

  it('keeps a new broadcast usable when Studio cannot verify replay unlisting', async () => {
    const studio = {
      checkAccount: vi
        .fn<StudioBrowser['checkAccount']>()
        .mockResolvedValue('signed-in'),
      signIn: vi.fn<StudioBrowser['signIn']>(),
      signOut: vi.fn<StudioBrowser['signOut']>(),
      applySettings: vi.fn<StudioBrowser['applySettings']>().mockResolvedValue({
        chat: {status: 'off'},
        comments: {status: 'on'},
        replay: {
          status: 'failed',
          step: 'replay',
          detail: 'replay row missing',
        },
      }),
    };
    const {controller, client} = setup(studio);
    await controller.initialize();
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockResolvedValue({id: 'broadcast'});
    vi.spyOn(client, 'bind').mockResolvedValue({id: 'broadcast'});
    vi.spyOn(client, 'setCategory').mockResolvedValue();
    vi.spyOn(client, 'updateLicense').mockResolvedValue();
    try {
      const reply = await controller.command({
        kind: 'create',
        serviceId: 'service',
        settings: {...settings, unlistReplay: true},
      });
      expect(studio.applySettings).toHaveBeenCalledExactlyOnceWith(
        expect.any(Promise),
        {
          comments: true,
          unlistReplay: true,
        },
        expect.anything(),
      );
      expect(reply).toMatchObject({
        ok: true,
        state: {
          broadcastId: 'broadcast',
          link: 'https://youtu.be/broadcast',
        },
      });
      await vi.waitFor(() =>
        expect(controller.get()).toMatchObject({
          studioChat: {status: 'off'},
          studioReplay: {status: 'failed', step: 'replay'},
        }),
      );
    } finally {
      controller.dispose();
    }
  });

  it('creates a broadcast without a warning when its video already has the default license', async () => {
    const {controller, client, fetch, log, oauth, preferences} = setup();
    preferences.read.mockResolvedValue({});
    vi.spyOn(oauth, 'token').mockResolvedValue(ACCESS_TOKEN);
    await controller.initialize();
    vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
    vi.spyOn(client, 'create').mockResolvedValue({id: 'broadcast'});
    vi.spyOn(client, 'bind').mockResolvedValue({id: 'broadcast'});
    vi.spyOn(client, 'setCategory').mockResolvedValue();
    fetch
      .mockResolvedValueOnce(
        Response.json({
          items: [{id: 'broadcast', status: {license: 'youtube'}}],
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          {error: {errors: [{reason: 'forbidden'}]}},
          {status: 403},
        ),
      );
    try {
      const reply = await controller.command({
        kind: 'create',
        serviceId: 'service',
        settings,
      });
      expect(reply).toMatchObject({
        ok: true,
        state: {broadcastId: 'broadcast'},
      });
      expect(reply.state.reason).toBeUndefined();
      expect(log.warn).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
    }
  });

  it.each([undefined, 'creativeCommon'] as const)(
    'sets license %s on a bound broadcast even when other options fail',
    async license => {
      const {controller, client, preferences, log} = setup();
      preferences.read.mockResolvedValue({
        thumbnail: {name: 'cover.jpg', mime: 'image/jpeg', data: '/9j/4AAA'},
      });
      await controller.initialize();
      vi.spyOn(client, 'stream').mockResolvedValue({id: 'stream'});
      vi.spyOn(client, 'create').mockResolvedValue({id: 'broadcast'});
      vi.spyOn(client, 'bind').mockResolvedValue({id: 'broadcast'});
      vi.spyOn(client, 'setCategory').mockRejectedValue(failure());
      const updateLicense = vi
        .spyOn(client, 'updateLicense')
        .mockResolvedValue();
      vi.spyOn(client, 'setThumbnail').mockRejectedValue(failure());
      try {
        const reply = await controller.command({
          kind: 'create',
          serviceId: 'service',
          settings: {...settings, ...(license ? {license} : {})},
        });
        expect(reply).toMatchObject({
          ok: true,
          state: {
            broadcastId: 'broadcast',
            link: 'https://youtu.be/broadcast',
            reason:
              '방송은 만들었지만 카테고리와 미리보기 이미지를 YouTube에 넣을 수 없습니다.',
          },
        });
        expect(
          log.warn.mock.calls.map(([message]): unknown => message),
        ).toEqual([
          'Could not set the YouTube category',
          'Could not set the YouTube thumbnail',
        ]);
        expect(updateLicense).toHaveBeenCalledExactlyOnceWith(
          'broadcast',
          license ?? 'youtube',
        );
      } finally {
        controller.dispose();
      }
    },
  );
});

describe('YouTube controller failure logging', () => {
  afterEach(() => vi.useRealTimers());

  it('logs a preferences read failure and retains the operator reason', async () => {
    const {controller, preferences, log} = setup();
    preferences.read.mockRejectedValue(failure());
    await controller.initialize();
    expect(controller.get().reason).toBe('방송 설정을 불러올 수 없습니다.');
    expectLogged(log, 'Could not read YouTube preferences');
  });

  it('logs a stream read failure and continues loading the account', async () => {
    const {controller, persistence, log} = setup();
    persistence.readStream.mockRejectedValue(failure());
    await controller.initialize();
    expect(controller.get()).toMatchObject({
      signedIn: true,
      reason: '스트림 선택을 불러올 수 없습니다.',
    });
    expectLogged(log, 'Could not read the selected YouTube stream');
  });

  it('logs an account read failure and retains the operator reason', async () => {
    const {controller, oauth, log} = setup();
    vi.mocked(oauth.signedIn).mockRejectedValue(failure());
    await controller.initialize();
    expect(controller.get().reason).toBe(
      'YouTube 계정 정보를 불러올 수 없습니다.',
    );
    expectLogged(log, 'Could not restore the YouTube account or broadcast');
  });

  it('logs a failed command with its action', async () => {
    const {controller, client, log} = setup();
    vi.spyOn(client, 'streams').mockRejectedValue(failure());
    expect(await controller.command({kind: 'listStreams'})).toMatchObject({
      ok: false,
    });
    expectLogged(log, 'YouTube command failed (listStreams)');
  });

  it('logs a category read failure once for concurrent requests', async () => {
    const {controller, client, log} = setup();
    await controller.initialize();
    vi.spyOn(client, 'categories').mockRejectedValue(failure());
    const replies = await Promise.all([
      controller.command({kind: 'listCategories'}),
      controller.command({kind: 'listCategories'}),
    ]);
    for (const reply of replies) {
      expect(reply).toMatchObject({
        ok: false,
        reason: '카테고리 목록을 불러올 수 없습니다.',
      });
    }
    expectLogged(log, 'Could not load YouTube categories');
  });

  it('logs a bind failure once and keeps the broadcast and its reason', async () => {
    const {controller, client, persistence, log} = setup();
    persistence.readBroadcast.mockResolvedValue({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'stream',
      bound: false,
    });
    vi.spyOn(client, 'bind').mockRejectedValue(failure());
    await controller.initialize();
    try {
      expect(await controller.command({kind: 'start'})).toMatchObject({
        ok: false,
        reason: 'YouTube에서 스트림 키와 방송의 연결을 확인할 수 없습니다.',
        state: {broadcastId: 'broadcast'},
      });
      expectLogged(log, 'Could not bind the YouTube broadcast to its stream');
    } finally {
      controller.dispose();
    }
  });

  it('preserves polling backoff when the tab is hidden and reopened', async () => {
    vi.useFakeTimers();
    const {controller, client, persistence, log} = setup();
    persistence.readBroadcast.mockResolvedValue({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'stream',
      bound: true,
    });
    const broadcast = vi
      .spyOn(client, 'broadcast')
      .mockRejectedValueOnce(failure())
      .mockResolvedValue({id: 'broadcast'});
    vi.spyOn(client, 'stream').mockResolvedValue(undefined);
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(controller.get().reason).toBe('방송 상태를 불러올 수 없습니다.');
      expectLogged(log, 'Could not poll the YouTube broadcast');
      controller.setBroadcastTabVisible(false);
      await vi.advanceTimersByTimeAsync(2000);
      controller.setBroadcastTabVisible(true);
      await vi.advanceTimersByTimeAsync(2999);
      expect(broadcast).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(broadcast).toHaveBeenCalledTimes(2);
      expect(controller.get().reason).toBeUndefined();
      expectLogged(log, 'Could not poll the YouTube broadcast');
    } finally {
      controller.dispose();
    }
  });

  it('clears a completed broadcast from disk without another stream health read', async () => {
    vi.useFakeTimers();
    const {controller, client, persistence, log} = setup();
    persistence.readBroadcast.mockResolvedValue({
      broadcastId: 'broadcast',
      serviceId: 'service',
      streamId: 'stream',
      bound: true,
    });
    const broadcast = vi.spyOn(client, 'broadcast').mockResolvedValue({
      id: 'broadcast',
      status: {lifeCycleStatus: 'complete'},
    });
    const stream = vi.spyOn(client, 'stream').mockResolvedValue(undefined);
    await controller.initialize();
    controller.setBroadcastTabVisible(true);
    try {
      await vi.advanceTimersByTimeAsync(5000);
      expect(controller.get()).toMatchObject({
        lifecycle: 'complete',
        health: 'noData',
      });
      expect(persistence.writeBroadcast.mock.calls).toEqual([[null]]);
      expect(broadcast).toHaveBeenCalledTimes(1);
      expect(stream).not.toHaveBeenCalled();
      expect(log.warn).not.toHaveBeenCalled();
    } finally {
      controller.dispose();
    }
  });
});
