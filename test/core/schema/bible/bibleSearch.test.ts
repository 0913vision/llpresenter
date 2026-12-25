import {it, expect} from 'vitest';
import {
  parseBibleSearchReply,
  parseBibleSearchRequest,
} from '@core/schema/bible/bibleSearch';
import {DEFAULT_BIBLE_ID} from '@core/schema/common/ids';

it('bounds requests and ties each bounded answer to its query', () => {
  const request = {input: '하늘', translation: DEFAULT_BIBLE_ID, limit: 1};
  expect(parseBibleSearchRequest(request).ok).toBe(true);
  expect(parseBibleSearchRequest({...request, input: '', warm: true}).ok).toBe(
    true,
  );
  expect(parseBibleSearchRequest({...request, warm: 'yes'}).ok).toBe(false);
  expect(parseBibleSearchRequest({...request, limit: 201}).ok).toBe(false);
  expect(parseBibleSearchRequest({...request, input: 'a'.repeat(257)}).ok).toBe(
    false,
  );
  const hit = {ref: '창세기 1:1', text: '하늘'};
  const reply = {...request, count: 2, hits: [hit]};
  expect(parseBibleSearchReply(request, reply).ok).toBe(true);
  expect(parseBibleSearchReply(request, {...reply, hits: [hit, hit]}).ok).toBe(
    false,
  );
  expect(parseBibleSearchReply(request, {...reply, input: '바다'}).ok).toBe(
    false,
  );
});
