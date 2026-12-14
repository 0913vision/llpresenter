import {expect, it, vi} from 'vitest';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import {YoutubeClient} from '@main/youtube/client';
import {YoutubeQuotaError} from '@main/youtube/failure';

function setup(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const onRequest = vi.fn();
  const onQuotaExceeded = vi.fn();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  return {
    fetch,
    onRequest,
    onQuotaExceeded,
    client: new YoutubeClient({
      baseUrl: 'https://example.test/',
      fetch,
      oauth: {token: vi.fn().mockResolvedValue('fixture')},
      log: vi.fn(),
      onRequest,
      onQuotaExceeded,
    }),
  };
}

it('queries upcoming and active broadcasts separately, omits stale results and sorts by scheduled start', async () => {
  const older = {
    id: 'older',
    snippet: {title: 'Older', scheduledStartTime: '2026-12-18T10:00:00Z'},
    status: {lifeCycleStatus: 'ready', privacyStatus: 'public'},
  };
  const current = {
    id: 'current',
    snippet: {title: 'Current', scheduledStartTime: '2026-12-19T10:00:00Z'},
    status: {lifeCycleStatus: 'live', privacyStatus: 'unlisted'},
  };
  const complete = {
    ...older,
    id: 'ended',
    status: {...older.status, lifeCycleStatus: 'complete'},
  };
  const {client, fetch, onRequest} = setup(
    Response.json({
      items: [
        older,
        {...current, status: {...current.status, lifeCycleStatus: 'ready'}},
        complete,
      ],
    }),
    Response.json({items: [current]}),
  );
  expect(await client.selectableBroadcasts()).toEqual([
    {
      id: 'current',
      title: 'Current',
      status: 'active',
      privacy: 'unlisted',
      scheduledStart: '2026-12-19T10:00:00.000Z',
    },
    {
      id: 'older',
      title: 'Older',
      status: 'upcoming',
      privacy: 'public',
      scheduledStart: '2026-12-18T10:00:00.000Z',
    },
  ]);
  expect(
    fetch.mock.calls.map(([url]) => {
      const params = new URL(url instanceof Request ? url.url : url)
        .searchParams;
      expect(params.has('mine')).toBe(false);
      return params.get('broadcastStatus');
    }),
  ).toEqual(['upcoming', 'active']);
  expect(onRequest.mock.calls).toEqual([
    ['liveBroadcasts.list'],
    ['liveBroadcasts.list'],
  ]);
});

it.each(['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'])(
  'recognizes HTTP 403 quota reason %s even after a different reason',
  async reason => {
    const {client, onQuotaExceeded} = setup(
      Response.json(
        {error: {errors: [{reason: 'forbidden'}, {reason}]}},
        {status: 403},
      ),
    );
    await expect(client.broadcast('broadcast')).rejects.toBeInstanceOf(
      YoutubeQuotaError,
    );
    expect(onQuotaExceeded).toHaveBeenCalledTimes(1);
  },
);

it.each([
  [403, 'forbidden'],
  [429, 'rateLimitExceeded'],
] as const)(
  'leaves HTTP %s with %s to ordinary failure handling',
  async (status, reason) => {
    const {client, onQuotaExceeded} = setup(
      Response.json({error: {errors: [{reason}]}}, {status}),
    );
    await expect(client.broadcast('broadcast')).rejects.toThrow();
    expect(onQuotaExceeded).not.toHaveBeenCalled();
  },
);

it('counts actual Data API attempts, including a retry after a 401', async () => {
  const {client, onRequest} = setup(
    Response.json({}, {status: 401}),
    Response.json({items: []}),
    Response.json({id: 'broadcast'}),
  );
  await client.broadcast('broadcast');
  await client.bind('broadcast', 'stream');
  expect(onRequest.mock.calls).toEqual([
    ['liveBroadcasts.list'],
    ['liveBroadcasts.list'],
    ['liveBroadcasts.bind'],
  ]);
});

it('leaves recording to YouTube when creating a broadcast', async () => {
  const {client, fetch} = setup(Response.json({id: 'broadcast'}));
  await client.create({
    ...DEFAULT_BROADCAST_DETAILS,
    title: 'Title',
    description: '',
    privacy: 'private',
    scheduleTime: '2026-11-29T01:00:00Z',
  });
  const request = fetch.mock.calls[0]?.[1];
  expect(request?.method).toBe('POST');
  if (typeof request?.body !== 'string') throw new Error('Expected JSON body');
  expect(JSON.parse(request.body)).not.toHaveProperty(
    'contentDetails.recordFromStart',
  );
});

it.each([true, false, undefined])(
  'preserves editable content details including a recording value of %s when updating DVR',
  async recordFromStart => {
    const editable = {
      monitorStream: {enableMonitorStream: true, broadcastStreamDelayMs: 1500},
      closedCaptionsType: 'closedCaptionsEmbedded',
      latencyPreference: 'normal',
      projection: '360',
      enableEmbed: true,
      enableAutoStart: false,
      ...(recordFromStart === undefined ? {} : {recordFromStart}),
      availabilityConfig: {globalConfig: {excludedRegionCodes: ['US']}},
    };
    const {client, fetch} = setup(
      Response.json({
        items: [
          {
            id: 'broadcast',
            contentDetails: {
              ...editable,
              monitorStream: {...editable.monitorStream, embedHtml: '<iframe>'},
              boundStreamId: 'stream',
              enableDvr: true,
            },
          },
        ],
      }),
      Response.json({id: 'broadcast'}),
    );
    await client.updateContentDetails('broadcast', {dvr: false});
    expect(fetch.mock.calls[0]?.[0]).toHaveProperty(
      'search',
      '?part=snippet%2Cstatus%2CcontentDetails&id=broadcast',
    );
    const [url, request] = fetch.mock.calls[1] ?? [];
    expect(url).toHaveProperty('search', '?part=contentDetails');
    expect(request?.method).toBe('PUT');
    if (typeof request?.body !== 'string') {
      throw new Error('Expected JSON body');
    }
    expect(JSON.parse(request.body)).toEqual({
      id: 'broadcast',
      contentDetails: {...editable, enableDvr: false},
    });
  },
);

it('refuses a content update without a monitor setting or with incompatible captions', async () => {
  for (const contentDetails of [
    {closedCaptionsType: 'closedCaptionsEmbedded'},
    {
      monitorStream: {enableMonitorStream: false},
      closedCaptionsType: 'closedCaptionsEmbedded',
    },
  ]) {
    const {client, fetch} = setup(
      Response.json({items: [{id: 'broadcast', contentDetails}]}),
    );
    await expect(
      client.updateContentDetails('broadcast', {latency: 'ultraLow'}),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});

it('updates the category with the current title, description, tags and languages', async () => {
  const snippet = {
    title: 'Title',
    description: 'Description',
    tags: ['tag'],
    defaultLanguage: 'ko',
    defaultAudioLanguage: 'ko',
    categoryId: '22',
  };
  const {client, fetch} = setup(
    Response.json({
      items: [{id: 'broadcast', snippet: {...snippet, channelId: 'channel'}}],
    }),
    Response.json({id: 'broadcast'}),
  );
  await client.updateVideoCategory('broadcast', '24');
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    method: 'PUT',
    body: JSON.stringify({
      id: 'broadcast',
      snippet: {...snippet, categoryId: '24'},
    }),
  });
});

it.each([
  {change: {selfDeclaredMadeForKids: true}} as const,
  {change: {license: 'youtube'}} as const,
])(
  'updates $change with the existing writable video status',
  async ({change}) => {
    const status = {
      privacyStatus: 'private',
      license: 'creativeCommon',
      publishAt: '2026-12-08T12:00:00Z',
      embeddable: true,
      publicStatsViewable: true,
      selfDeclaredMadeForKids: false,
    };
    const {client, fetch} = setup(
      Response.json({
        items: [{id: 'broadcast', status: {...status, madeForKids: false}}],
      }),
      Response.json({id: 'broadcast'}),
    );
    if ('license' in change) {
      await client.updateLicense('broadcast', change.license);
    } else {
      await client.updateMadeForKids(
        'broadcast',
        change.selfDeclaredMadeForKids,
      );
    }
    expect(fetch.mock.calls[1]?.[0]).toHaveProperty('search', '?part=status');
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({
        id: 'broadcast',
        status: {...status, ...change},
      }),
    });
  },
);

it('accepts a successful empty delete response and propagates a refusal', async () => {
  const {client, fetch} = setup(
    new Response(null, {status: 204}),
    Response.json({error: {errors: [{reason: 'forbidden'}]}}, {status: 403}),
  );
  await expect(client.deleteBroadcast('broadcast')).resolves.toBeUndefined();
  expect(fetch.mock.calls[0]?.[0]).toHaveProperty('search', '?id=broadcast');
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({method: 'DELETE'});
  await expect(client.deleteBroadcast('broadcast')).rejects.toThrow(
    '거부했습니다',
  );
});
