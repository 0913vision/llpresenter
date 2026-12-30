import {describe, expect, it} from 'vitest';
import * as v from 'valibot';
import {
  broadcastSettingsSchema,
  DEFAULT_BROADCAST_DETAILS,
  YOUTUBE_SHARE_TEMPLATE_MAX,
} from '@core/schema/youtube/youtube';
import {serviceSchema, templateSchema} from '@core/schema/services/service';
import {
  parseSavedYoutubeBroadcast,
  parseYoutubeCommand,
  parseYoutubePreferences,
  parseYoutubeReply,
  parseYoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {parseYoutubeResponse} from '@core/schema/youtube/youtubeResponse';
import {
  preferencesSchema,
  withPreferenceDefaults,
} from '@core/schema/app/preferences';

const SETTINGS = {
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
};

it('validates transient signal state and broadcast-specific cancellation', () => {
  const state = {
    signedIn: true,
    streams: [],
    health: 'noData',
    startArmed: true,
    signalActive: false,
  };
  expect(parseYoutubeState(state)).toEqual({ok: true, value: state});
  expect(parseYoutubeState({...state, signalActive: 'active'}).ok).toBe(false);
  expect(parseYoutubeState({...state, startArmed: 1}).ok).toBe(false);
  const cancel = {kind: 'cancelStart', broadcastId: 'broadcast'};
  expect(parseYoutubeCommand(cancel)).toEqual({ok: true, value: cancel});
  expect(parseYoutubeCommand({...cancel, broadcastId: ''}).ok).toBe(false);
});

it('validates attach commands and bounded broadcast choices with Studio readings', () => {
  const attach = {
    kind: 'attachBroadcast',
    broadcastId: 'broadcast',
    serviceId: 'service',
  };
  expect(parseYoutubeCommand(attach)).toEqual({ok: true, value: attach});
  expect(parseYoutubeCommand({...attach, broadcastId: '../broadcast'}).ok).toBe(
    false,
  );
  expect(parseYoutubeCommand({...attach, serviceId: ''}).ok).toBe(false);
  const list = {kind: 'listBroadcasts'};
  expect(parseYoutubeCommand(list)).toEqual({ok: true, value: list});
  const choice = {
    id: 'broadcast',
    title: 'Broadcast',
    privacy: 'private',
    status: 'active',
    scheduledStart: '2026-12-20T10:00:00Z',
  };
  const state = {
    signedIn: true,
    streams: [],
    health: 'noData',
    studioChat: {status: 'on'},
    studioComments: {status: 'paused'},
  };
  const reply = {ok: true, state, broadcasts: [choice]};
  expect(parseYoutubeReply(reply)).toEqual({ok: true, value: reply});
  expect(
    parseYoutubeReply({...reply, broadcasts: [{...choice, status: 'complete'}]})
      .ok,
  ).toBe(false);
  expect(
    parseYoutubeReply({
      ...reply,
      broadcasts: [{...choice, scheduledStart: 'soon'}],
    }).ok,
  ).toBe(false);
  expect(
    parseYoutubeReply({
      ...reply,
      broadcasts: Array.from({length: 1001}, () => choice),
    }).ok,
  ).toBe(false);
  expect(parseYoutubeState({...state, studioChat: {status: 'paused'}}).ok).toBe(
    false,
  );
});

it('accepts a bounded YouTube work snapshot and rejects invalid job states', () => {
  const state = {signedIn: false, streams: [], health: 'noData'};
  expect(parseYoutubeState(state).ok).toBe(true);
  const running = {
    broadcastSetup: {id: 1, phase: 'running'},
    signIn: {id: 2, phase: 'running'},
  };
  expect(parseYoutubeState({...state, work: running})).toEqual({
    ok: true,
    value: {...state, work: running},
  });
  for (const job of [
    {id: 0, phase: 'running'},
    {id: Number.MAX_SAFE_INTEGER + 1, phase: 'running'},
    {id: 1, phase: 'waiting'},
  ]) {
    expect(parseYoutubeState({...state, work: {signIn: job}}).ok).toBe(false);
  }
});

it('accepts a valid quota reset timestamp and rejects invalid dates', () => {
  const state = {signedIn: true, streams: [], health: 'noData'};
  const paused = {...state, quotaResetAt: Date.parse('2026-12-14T08:00:00Z')};
  expect(parseYoutubeState(paused)).toEqual({ok: true, value: paused});
  for (const quotaResetAt of [-1, 0.5, 8.64e15 + 1, 'tomorrow']) {
    expect(parseYoutubeState({...state, quotaResetAt}).ok).toBe(false);
  }
});

it('accepts an optional broadcast service name within the service name limit', () => {
  const state = {signedIn: true, streams: [], health: 'noData'};
  expect(parseYoutubeState(state).ok).toBe(true);
  const named = {...state, serviceName: '수요예배'};
  expect(parseYoutubeState(named)).toEqual({ok: true, value: named});
  expect(parseYoutubeState({...state, serviceName: 'x'.repeat(257)}).ok).toBe(
    false,
  );
});

it('loads older saved broadcasts and validates the optional creation time', () => {
  const saved = {
    broadcastId: 'broadcast',
    serviceId: 'service',
    streamId: 'stream',
    bound: true,
  };
  expect(parseSavedYoutubeBroadcast(saved)).toEqual({ok: true, value: saved});
  const created = {...saved, createdAt: '2026-12-14T09:00:00.000Z'};
  expect(parseSavedYoutubeBroadcast(created)).toEqual({
    ok: true,
    value: created,
  });
  expect(parseSavedYoutubeBroadcast({...saved, createdAt: 'recently'}).ok).toBe(
    false,
  );
  const studio = {
    broadcastId: saved.broadcastId,
    studioChat: {status: 'off', verifiedAt: created.createdAt},
    studioComments: {status: 'paused', verifiedAt: created.createdAt},
  };
  expect(parseSavedYoutubeBroadcast({...saved, studio})).toEqual({
    ok: true,
    value: {...saved, studio},
  });
  expect(
    parseSavedYoutubeBroadcast({
      ...saved,
      studio: {...studio, broadcastId: 'other'},
    }),
  ).toEqual({ok: true, value: saved});
  expect(
    parseSavedYoutubeBroadcast({
      ...saved,
      studio: {
        ...studio,
        studioChat: {status: 'pending', verifiedAt: created.createdAt},
      },
    }).ok,
  ).toBe(false);
});

describe('broadcast settings', () => {
  it('validates replay status and its failure step', () => {
    const state = {signedIn: true, streams: [], health: 'noData'};
    for (const studioReplay of [
      {status: 'pending'},
      {status: 'on'},
      {status: 'off'},
      {status: 'failed', step: 'replay'},
    ]) {
      expect(parseYoutubeState({...state, studioReplay})).toEqual({
        ok: true,
        value: {...state, studioReplay},
      });
    }
    expect(
      parseYoutubeState({
        ...state,
        studioReplay: {status: 'failed', step: 'unknown'},
      }).ok,
    ).toBe(false);
  });

  it('loads preferences saved before comments, replay and license were added', () => {
    const {
      comments: _comments,
      unlistReplay: _unlistReplay,
      license: _license,
      ...legacy
    } = DEFAULT_BROADCAST_DETAILS;
    expect(parseYoutubePreferences(legacy)).toEqual({ok: true, value: legacy});
    expect(DEFAULT_BROADCAST_DETAILS.unlistReplay).toBe(false);
  });

  it.each([
    {comments: true, unlistReplay: true, license: 'youtube'},
    {comments: false, unlistReplay: false, license: 'creativeCommon'},
  ])(
    'keeps comments, replay and license in preferences and commands: %o',
    details => {
      const preferences = {...DEFAULT_BROADCAST_DETAILS, ...details};
      expect(parseYoutubePreferences(preferences)).toEqual({
        ok: true,
        value: preferences,
      });
      const command = {
        kind: 'saveBroadcastOptions',
        broadcastId: null,
        details,
      };
      expect(parseYoutubeCommand(command)).toEqual({ok: true, value: command});
      expect(
        v.parse(broadcastSettingsSchema, {...SETTINGS, ...details}),
      ).toEqual({...SETTINGS, ...details});
    },
  );

  it.each([{comments: 'off'}, {unlistReplay: 'off'}, {license: 'custom'}])(
    'refuses invalid comments, replay and license values: %o',
    details => {
      expect(
        parseYoutubePreferences({...DEFAULT_BROADCAST_DETAILS, ...details}).ok,
      ).toBe(false);
      expect(
        parseYoutubeCommand({
          kind: 'saveBroadcastOptions',
          broadcastId: null,
          details,
        }).ok,
      ).toBe(false);
      expect(v.is(broadcastSettingsSchema, {...SETTINGS, ...details})).toBe(
        false,
      );
    },
  );

  it('validates targeted broadcast option updates and deletion', () => {
    const options = {
      kind: 'saveBroadcastOptions',
      broadcastId: 'broadcast',
      details: {captions: 'closedCaptionsEmbedded'},
    };
    expect(parseYoutubeCommand(options)).toEqual({ok: true, value: options});
    expect(
      parseYoutubeCommand({
        ...options,
        broadcastId: null,
        details: {embed: false},
      }).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({...options, details: {captions: 'unknown'}}).ok,
    ).toBe(false);
    expect(parseYoutubeCommand({...options, details: {}}).ok).toBe(false);
    expect(
      parseYoutubeCommand({kind: options.kind, broadcastId: null}).ok,
    ).toBe(false);
    expect(
      parseYoutubeCommand({kind: 'deleteBroadcast', broadcastId: 'broadcast'})
        .ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({kind: 'deleteBroadcast', broadcastId: ''}).ok,
    ).toBe(false);
  });
  it.each([
    {kind: 'saveDetails'},
    {kind: 'saveBroadcastOptions', broadcastId: 'broadcast'},
  ])('ignores the retired recording option in $kind', command => {
    expect(
      parseYoutubeCommand({...command, details: {recordFromStart: false}}).ok,
    ).toBe(false);
    expect(
      parseYoutubeCommand({
        ...command,
        details: {dvr: false, recordFromStart: false},
      }),
    ).toEqual({ok: true, value: {...command, details: {dvr: false}}});
  });

  it('ignores a retired recording setting on broadcast creation', () => {
    const command = {kind: 'create', serviceId: 'service', settings: SETTINGS};
    expect(
      parseYoutubeCommand({
        ...command,
        settings: {...SETTINGS, recordFromStart: false},
      }),
    ).toEqual({ok: true, value: command});
  });
  it('accepts only key and server copy commands', () => {
    for (const field of ['key', 'server']) {
      const command = {kind: 'copyStream', field};
      expect(parseYoutubeCommand(command)).toEqual({ok: true, value: command});
    }
    for (const field of [undefined, 'cdn', 0]) {
      expect(parseYoutubeCommand({kind: 'copyStream', field}).ok).toBe(false);
    }
  });

  it('accepts only a bounded video ID for opening Studio', () => {
    for (const kind of ['openStudio', 'disableStudioChat']) {
      const command = {kind, broadcastId: 'aB_2-3'};
      expect(parseYoutubeCommand(command)).toEqual({ok: true, value: command});
      for (const broadcastId of ['', '../live', 'a?hl=en', 'x'.repeat(257)]) {
        expect(parseYoutubeCommand({...command, broadcastId}).ok).toBe(false);
      }
    }
  });

  it('accepts Studio sign-out without an operator-supplied profile path', () => {
    const command = {kind: 'signOutStudio'};
    expect(parseYoutubeCommand(command)).toEqual({ok: true, value: command});
    expect(parseYoutubeCommand({kind: ['signOutStudio']}).ok).toBe(false);
    expect(parseYoutubeCommand({...command, profileRoot: 'other'})).toEqual({
      ok: true,
      value: command,
    });
  });

  it('preserves verified Studio status and rejects a failed step it cannot display', () => {
    const state = {signedIn: true, streams: [], health: 'noData'};
    const signedIn = {
      ...state,
      studioAccount: 'signed-in',
      studioChat: {status: 'off'},
    };
    expect(parseYoutubeState(signedIn)).toEqual({ok: true, value: signedIn});
    expect(
      parseYoutubeState({
        ...state,
        studioChat: {status: 'failed', step: 'unknown'},
      }).ok,
    ).toBe(false);
  });

  it('carries progress for each Studio setting and rejects unknown progress steps', () => {
    const state = {signedIn: true, streams: [], health: 'noData'};
    for (const setting of ['studioChat', 'studioComments', 'studioReplay']) {
      const progress = {...state, [setting]: {status: 'pending', step: 'load'}};
      expect(parseYoutubeState(progress)).toEqual({ok: true, value: progress});
      expect(
        parseYoutubeState({
          ...state,
          [setting]: {status: 'pending', step: 'unknown'},
        }).ok,
      ).toBe(false);
    }
  });

  it('accepts optional ingestion fields and rejects invalid values', () => {
    const response = (ingestionAddress: unknown) => ({
      items: [{id: 'stream', cdn: {ingestionInfo: {ingestionAddress}}}],
    });
    const value = response('rtmp://example.test/live2');
    expect(parseYoutubeResponse(value)).toEqual({ok: true, value});
    for (const invalid of ['', 'x'.repeat(4097), 42]) {
      expect(parseYoutubeResponse(response(invalid)).ok).toBe(false);
    }
  });

  it('preserves string error domains and ignores other domain values', () => {
    const errors = [
      {reason: 'forbidden', domain: 'youtube.thumbnail'},
      {reason: 'quotaExceeded', domain: 42},
      {reason: 'insufficientPermissions'},
    ];
    expect(parseYoutubeResponse({error: {errors}})).toEqual({
      ok: true,
      value: {
        error: {errors: [errors[0], {reason: 'quotaExceeded'}, errors[2]]},
      },
    });
  });

  it('accepts optional stream refresh and rejects non-boolean values', () => {
    expect(parseYoutubeCommand({kind: 'listStreams'})).toEqual({
      ok: true,
      value: {kind: 'listStreams'},
    });
    expect(parseYoutubeCommand({kind: 'listStreams', refresh: true})).toEqual({
      ok: true,
      value: {kind: 'listStreams', refresh: true},
    });
    expect(parseYoutubeCommand({kind: 'listStreams', refresh: 'true'}).ok).toBe(
      false,
    );
  });

  it('accepts an optional bounded stream name in preferences and IPC', () => {
    const state = {
      signedIn: true,
      streams: [],
      health: 'noData',
      streamId: 'past',
    };
    const preferences = {
      format: 'llsettings.preferences',
      schemaVersion: 1,
      youtubeStreamId: 'past',
    };
    expect(parseYoutubeState(state).ok).toBe(true);
    expect(v.safeParse(preferencesSchema, preferences).success).toBe(true);
    const name = '자동 생성된 키 (11월 30일 방송)';
    expect(parseYoutubeState({...state, streamName: name})).toMatchObject({
      ok: true,
      value: {streamName: name},
    });
    expect(
      v.safeParse(preferencesSchema, {...preferences, youtubeStreamName: name}),
    ).toMatchObject({success: true, output: {youtubeStreamName: name}});
    for (const invalid of ['', 'x'.repeat(257), 42]) {
      expect(parseYoutubeState({...state, streamName: invalid}).ok).toBe(false);
      expect(
        v.safeParse(preferencesSchema, {
          ...preferences,
          youtubeStreamName: invalid,
        }).success,
      ).toBe(false);
    }
  });

  it('accepts the new preference and broadcast-scoped commands with bounded fields', () => {
    expect(
      parseYoutubeCommand({kind: 'saveDetails', details: {dvr: false}}).ok,
    ).toBe(true);
    expect(parseYoutubeCommand({kind: 'saveDetails', details: {}}).ok).toBe(
      false,
    );
    expect(
      parseYoutubeCommand({
        kind: 'saveDetails',
        details: DEFAULT_BROADCAST_DETAILS,
      }).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({
        kind: 'saveDetails',
        details: {...DEFAULT_BROADCAST_DETAILS, category: 'text'},
      }).ok,
    ).toBe(false);
    const preview = {
      name: 'preview.png',
      mime: 'image/png',
      data: 'iVBORw0KGgo=',
    };
    expect(
      parseYoutubeCommand({kind: 'saveThumbnail', thumbnail: preview}).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({
        kind: 'saveThumbnail',
        thumbnail: {...preview, mime: 'image/gif'},
      }).ok,
    ).toBe(false);
    expect(
      parseYoutubeCommand({kind: 'saveThumbnail', thumbnail: null}).ok,
    ).toBe(true);
    const transition = {
      kind: 'transitionBroadcast',
      broadcastId: 'broadcast',
      action: 'stop',
    };
    expect(parseYoutubeCommand(transition).ok).toBe(true);
    expect(parseYoutubeCommand({...transition, broadcastId: ''}).ok).toBe(
      false,
    );
    const privacy = {
      kind: 'updatePrivacy',
      broadcastId: 'broadcast',
      privacy: 'private',
    };
    expect(parseYoutubeCommand(privacy).ok).toBe(true);
    expect(parseYoutubeCommand({...privacy, privacy: 'everybody'}).ok).toBe(
      false,
    );
    const metadata = {
      ...privacy,
      kind: 'updateBroadcast',
      title: 'Title',
      description: '',
    };
    expect(parseYoutubeCommand(metadata).ok).toBe(true);
    expect(parseYoutubeCommand({...metadata, title: ''}).ok).toBe(false);
    expect(
      parseYoutubeCommand({
        kind: 'create',
        serviceId: 'service',
        settings: SETTINGS,
        directStart: true,
      }).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({
        kind: 'create',
        serviceId: 'service',
        settings: SETTINGS,
        directStart: 'yes',
      }).ok,
    ).toBe(false);
  });

  it('passes the stored client ID and strips credentials from state', () => {
    const result = parseYoutubeState({
      signedIn: true,
      streams: [],
      health: 'noData',
      clientId: 'client-id',
      clientSecret: 'private-field',
      refreshToken: 'private-field',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        signedIn: true,
        streams: [],
        health: 'noData',
        clientId: 'client-id',
      },
    });
  });

  it('accepts bounded broadcast templates on service and template files', () => {
    const file = {
      format: 'llservice',
      schemaVersion: 1,
      id: 'a41e0c52-7e1f-4a2b-8c3d-4e5f60718293',
      name: 'Service A',
      order: [],
    };
    const youtube = {
      title: '',
      description: '',
      privacy: 'private',
    };
    for (const schema of [serviceSchema, templateSchema]) {
      expect(v.safeParse(schema, file).success).toBe(true);
      expect(v.safeParse(schema, {...file, youtube}).success).toBe(true);
      const kakaoMessage = '{방송 링크}\n{월}월 {일}일 {예배}';
      expect(
        v.safeParse(schema, {...file, youtube: {...youtube, kakaoMessage}}),
      ).toMatchObject({success: true, output: {youtube: {kakaoMessage}}});
      for (const invalid of [0, 'x'.repeat(YOUTUBE_SHARE_TEMPLATE_MAX + 1)]) {
        expect(
          v.safeParse(schema, {
            ...file,
            youtube: {...youtube, kakaoMessage: invalid},
          }).success,
        ).toBe(false);
      }
      expect(
        v.safeParse(schema, {
          ...file,
          youtube: {...youtube, description: 'x'.repeat(10001)},
        }).success,
      ).toBe(false);
    }
  });
  it('stores a bounded selected stream in preferences', () => {
    const input = {
      format: 'llsettings.preferences',
      schemaVersion: 1,
      youtubeStreamId: 'stream',
    };
    const parsed = v.safeParse(preferencesSchema, input);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(withPreferenceDefaults(parsed.output).youtubeStreamId).toBe(
        'stream',
      );
    }
    expect(
      v.safeParse(preferencesSchema, {
        ...input,
        youtubeStreamId: 'x'.repeat(257),
      }).success,
    ).toBe(false);
  });
  it('accepts broadcast creation and refuses an empty OAuth client ID', () => {
    expect(
      parseYoutubeCommand({
        kind: 'create',
        serviceId: 'service',
        settings: SETTINGS,
      }).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({
        kind: 'signIn',
        clientId: '',
        clientSecret: 'secret',
      }).ok,
    ).toBe(false);
  });
  it('accepts valid settings and enforces YouTube length limits', () => {
    expect(v.safeParse(broadcastSettingsSchema, SETTINGS).success).toBe(true);
    expect(
      v.safeParse(broadcastSettingsSchema, {
        ...SETTINGS,
        title: 'a'.repeat(101),
      }).success,
    ).toBe(false);
    expect(
      v.safeParse(broadcastSettingsSchema, {
        ...SETTINGS,
        description: 'a'.repeat(5001),
      }).success,
    ).toBe(false);
    expect(
      v.safeParse(broadcastSettingsSchema, {...SETTINGS, privacy: 'other'})
        .success,
    ).toBe(false);
  });
});
