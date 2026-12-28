const SONG = {
  name: '곡',
  subject: '곡이',
  object: '곡을',
  as: '곡으로',
  icon: 'song',
} as const;
const SCORE = {
  name: '악보',
  subject: '악보가',
  object: '악보를',
  as: '악보로',
  icon: 'score',
} as const;

/** The library kind and its Korean particles in labels and questions. */
export function songWords(score?: true) {
  return score ? SCORE : SONG;
}
