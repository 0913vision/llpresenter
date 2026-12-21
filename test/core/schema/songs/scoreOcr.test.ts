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

it('validates one optional placement per placed picture', () => {
  const rect = {x: 0.1, y: 0.2, width: 0.5, height: 0.6};
  const group = {
    number: 1,
    pictures: ['picture-0', 'picture-1'],
    placements: [{frame: rect, crop: rect}, null],
  };
  expect(parseScorePictureGroups([group])).toEqual([group]);
  expect(() => parseScorePictureGroups([{...group, placements: []}])).toThrow();
  expect(() =>
    parseScorePictureGroups([
      {...group, placements: [{frame: {...rect, width: 0}, crop: rect}, null]},
    ]),
  ).toThrow();
});
