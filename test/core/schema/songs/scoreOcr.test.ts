import {expect, it} from 'vitest';
import {
  parseScoreOcrReply,
  parseScorePictureGroups,
} from '@core/schema/songs/scoreOcr';
it('parses UTF-8 Korean JSON with correct band count and rejects malformed replies', () => {
  expect(
    parseScoreOcrReply(
      `\uFEFF${JSON.stringify({available: true, bands: [['가 나']]})}`,
      1,
    ),
  ).toEqual({available: true, bands: [['가 나']]});
  expect(() =>
    parseScoreOcrReply('{"available":true,"bands":[]}', 1),
  ).toThrow();
  expect(() =>
    parseScoreOcrReply('{"available":true,"bands":[[1]]}', 1),
  ).toThrow();
  expect(parseScoreOcrReply('{"available":false,"bands":[]}', 1)).toEqual({
    available: false,
    bands: [],
  });
});
it('validates extracted picture names and slide numbers', () => {
  expect(
    parseScorePictureGroups([{number: 1, pictures: ['picture-0']}]),
  ).toEqual([{number: 1, pictures: ['picture-0']}]);
  expect(() => parseScorePictureGroups([{number: 0, pictures: []}])).toThrow();
  expect(() =>
    parseScorePictureGroups([{number: 1, pictures: ['../score.png']}]),
  ).toThrow();
});
