import {expect, it} from 'vitest';
import {parseStudioScreenshot} from '@core/schema/youtube/studioProtocol';

it('accepts a base64 screenshot in a DevTools response', () => {
  expect(parseStudioScreenshot({data: '/9j/2Q=='})).toEqual({data: '/9j/2Q=='});
});

it.each([{}, {data: ''}, {data: 'not base64!'}])(
  'rejects a DevTools response without screenshot data',
  response => {
    expect(() => parseStudioScreenshot(response)).toThrow();
  },
);
