import {describe, expect, it} from 'vitest';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {
  parseMediaCheckRequest,
  parseMediaRevealRequest,
  parseMediaStamps,
  parseMissingMedia,
  parseThumbnailWork,
} from '@core/schema/media/mediaFiles';

const ID = '00000000-0000-4000-8000-000000000001';

describe('media file payloads', () => {
  it('accepts thumbnail work only with a media id and known phase', () => {
    expect(parseThumbnailWork({mediaId: ID, phase: 'running'})).toEqual({
      ok: true,
      value: {mediaId: ID, phase: 'running'},
    });
    expect(parseThumbnailWork({mediaId: 'bad', phase: 'running'}).ok).toBe(
      false,
    );
    expect(parseThumbnailWork({mediaId: ID, phase: 'pending'}).ok).toBe(false);
  });
  it('reads the missing media ids up to the media list cap', () => {
    expect(parseMissingMedia([])).toEqual({ok: true, value: []});
    expect(parseMissingMedia([ID])).toEqual({ok: true, value: [ID]});
    expect(
      parseMissingMedia(Array.from({length: MEDIA_LIMITS.items}, () => ID)).ok,
    ).toBe(true);
  });

  it.each([
    null,
    ID,
    ['not-a-uuid'],
    Array.from({length: MEDIA_LIMITS.items + 1}, () => ID),
  ])('rejects the missing set %#', value => {
    expect(parseMissingMedia(value).ok).toBe(false);
  });

  it('reads when each media file was last changed, as whole milliseconds', () => {
    expect(parseMediaStamps({})).toEqual({ok: true, value: {}});
    expect(parseMediaStamps({[ID]: 1_700_000_000_000})).toEqual({
      ok: true,
      value: {[ID]: 1_700_000_000_000},
    });
  });

  it.each([null, [ID], {bad: 1}, {[ID]: -1}, {[ID]: 1.5}, {[ID]: '1'}])(
    'rejects the media times %#',
    value => {
      expect(parseMediaStamps(value).ok).toBe(false);
    },
  );

  it('reads a reveal request like a check request', () => {
    expect(parseMediaRevealRequest({mediaId: ID, extra: 1})).toEqual({
      ok: true,
      value: {mediaId: ID},
    });
    expect(parseMediaRevealRequest({mediaId: 'bad'}).ok).toBe(false);
  });

  it('reads a check request and drops unknown fields', () => {
    expect(parseMediaCheckRequest({mediaId: ID, extra: 1})).toEqual({
      ok: true,
      value: {mediaId: ID},
    });
    for (const value of [null, {}, {mediaId: 'bad'}, [ID]]) {
      expect(parseMediaCheckRequest(value).ok).toBe(false);
    }
  });
});
