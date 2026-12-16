import {expect, it} from 'vitest';
import {
  parseStudioNetworkEvent,
  parseStudioRequestKeys,
  parseStudioScreenshot,
} from '@core/schema/youtube/studioProtocol';

it('accepts a base64 screenshot in a DevTools response', () => {
  expect(parseStudioScreenshot({data: '/9j/2Q=='})).toEqual({data: '/9j/2Q=='});
});

it.each([{}, {data: ''}, {data: 'not base64!'}])(
  'rejects a DevTools response without screenshot data',
  response => {
    expect(() => parseStudioScreenshot(response)).toThrow();
  },
);

const saveRequest = {
  sessionId: 'studio',
  method: 'Network.requestWillBeSent',
  params: {
    requestId: 'save',
    timestamp: 1,
    wallTime: 2,
    request: {
      method: 'POST',
      url: 'https://studio.youtube.test/youtubei/v1/video_manager/metadata_update?private=value#fragment',
      headers: {Cookie: 'private'},
      postData:
        '{"title":"private title","context":{"token":"private"},"encryptedVideoId":"private id"}',
    },
  },
};

it('extracts the request path, timing, and sorted body keys without private request values', () => {
  expect(
    parseStudioNetworkEvent(JSON.stringify(saveRequest), 'studio'),
  ).toEqual({
    kind: 'start',
    requestId: 'save',
    timestamp: 1,
    wallTime: 2,
    method: 'POST',
    path: '/youtubei/v1/video_manager/metadata_update',
    saveKeys: 'context,encryptedVideoId,title',
  });
});

it.each(['GET', 'HEAD'])('omits body keys for %s requests', method => {
  const {params} = saveRequest;
  const event = {
    ...saveRequest,
    params: {...params, request: {...params.request, method}},
  };
  expect(
    parseStudioNetworkEvent(JSON.stringify(event), 'studio'),
  ).not.toHaveProperty('saveKeys');
});

it.each([undefined, 'private', '[]', 'null', '"private"'])(
  'returns unknown keys for an unreadable request body',
  postData => {
    expect(parseStudioRequestKeys({postData})).toBeNull();
  },
);

it('extracts only top-level keys from the fetched request body', () => {
  expect(
    parseStudioRequestKeys({postData: '{"z":42,"a":{"nested":true}}'}),
  ).toBe('a,z');
});

it('ignores network events from another session or without request timing', () => {
  expect(
    parseStudioNetworkEvent(JSON.stringify(saveRequest), 'other'),
  ).toBeUndefined();
  const malformed = {
    ...saveRequest,
    params: {...saveRequest.params, wallTime: null},
  };
  expect(
    parseStudioNetworkEvent(JSON.stringify(malformed), 'studio'),
  ).toBeUndefined();
});

it.each([200, 403, '200', 0])(
  'validates HTTP response status %s from DevTools',
  status => {
    const event = {
      sessionId: 'studio',
      method: 'Network.responseReceived',
      params: {
        requestId: 'save',
        timestamp: 2,
        response: {status, headers: {Cookie: 'private'}},
      },
    };
    expect(parseStudioNetworkEvent(JSON.stringify(event), 'studio')).toEqual(
      status === 200 || status === 403
        ? {kind: 'response', requestId: 'save', timestamp: 2, status}
        : undefined,
    );
  },
);
