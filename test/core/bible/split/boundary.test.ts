import {describe, expect, it} from 'vitest';
import {
  PENALTY_MAX,
  PENALTY_PARTICLE,
  PENALTY_WORD,
  boundaryPenalty,
  classifyEnding,
  penaltyLabel,
  tokenize,
} from '@core/bible/split/boundary';

describe('Bible split boundaries', () => {
  it.each([
    '이르되',
    '가로되',
    '말하되',
    '대답하되',
    '묻되',
    '외치되',
    '명하되',
    '이르시되',
    '말씀하시되',
    '이르기를',
    '말하기를',
    '말씀하시기를',
    '이르되,',
    '말하되:',
    '말하기를：',
  ])('keeps %s with the quote', word => {
    expect(boundaryPenalty(word, '나는')).toBe(PENALTY_PARTICLE);
  });

  it.each(['다다이르되', '이르되었다', '이르되.', '말하되요'])(
    'keeps the sentence ending for %s',
    word => {
      expect(boundaryPenalty(word, '나는')).toBe(0);
    },
  );

  it.each([
    ['속여', '이기며'],
    ['하여', '말하고'],
  ])('scores %s | %s as a word boundary', (left, right) => {
    expect(boundaryPenalty(left, right)).toBe(PENALTY_WORD);
    expect(boundaryPenalty(right, '친구가')).toBe(
      classifyEnding(right) === 'final' ? 0 : 14,
    );
  });

  it.each([
    '이기면서',
    '이기니',
    '이기나',
    '이긴지라',
    '이기는지라',
    '이기더라',
    '이기고',
    '이기며',
    '이기도다',
    '이기니라',
    '이기느냐',
  ])('keeps the closing predicate %s with the first verb', word => {
    expect(boundaryPenalty('속여', word)).toBe(PENALTY_WORD);
  });

  it.each([
    '어려서',
    '앉아서',
    '돌아와서',
    '말하여서',
    '밝은',
    '걷는',
    '갈',
    '먹을',
    '보던',
    '다시',
    '나무',
    '그러나',
  ])('keeps the clause boundary before %s', word => {
    expect(boundaryPenalty('속여', word)).toBe(14);
  });

  it.each([
    ['지혜와', PENALTY_PARTICLE],
    ['일어나', PENALTY_PARTICLE],
    ['지켜', PENALTY_WORD],
    ['잡아', PENALTY_WORD],
    ['열어', PENALTY_WORD],
    ['노래해', PENALTY_WORD],
    ['배워', PENALTY_WORD],
    ['잡아서', 14],
    ['달려가', PENALTY_PARTICLE],
  ])('keeps the original cost after %s', (word, cost) => {
    expect(boundaryPenalty(word, '보며')).toBe(cost);
    expect(boundaryPenalty(word, '친구가')).toBe(cost);
  });

  it.each([
    ['웃으며', '친구가'],
    ['속여', '친구가'],
    ['속여', '나무'],
    ['속여,', '이기며'],
    ['속여', '사과'],
  ])('preserves %s | %s outside a serial verb', (left, right) => {
    expect(boundaryPenalty(left, right)).toBe(14);
  });

  it.each(['만난', '바다'])(
    'keeps the dependent-word adjustment before %s',
    word => {
      expect(boundaryPenalty('속여', word)).toBe(14 + 25);
    },
  );

  it.each([
    '그러므로',
    '그런즉',
    '그러나',
    '그런데',
    '그리하여',
    '그러면',
    '이러므로',
    '이에',
    '또',
    '또한',
    '곧',
    '오직',
    '다만',
    '만일',
    '비록',
    '그러나,',
  ])(
    'preserves the preceding boundary and sets a minimum cost after %s',
    word => {
      expect(boundaryPenalty('끝났다', word)).toBe(0);
      expect(boundaryPenalty('웃으며', word)).toBe(14);
      expect(boundaryPenalty(word, '친구가')).toBeGreaterThanOrEqual(60);
    },
  );

  it.each([
    ['그러나', 80],
    ['그런데', 80],
    ['이에', 80],
    ['다만', 80],
    ['그러므로', 60],
    ['또', 60],
  ])('scores the boundary after %s at %i', (word, cost) => {
    expect(boundaryPenalty(word, '친구가')).toBe(cost);
  });

  it('applies the minimum after the dependent-word adjustment and cap', () => {
    expect(boundaryPenalty('또', '것')).toBe(70);
    expect(boundaryPenalty('이에', '것')).toBe(PENALTY_MAX);
  });

  it('matches whole adverbs and keeps the sentence boundary before 또한', () => {
    expect(boundaryPenalty('또다시', '친구가')).toBe(PENALTY_WORD);
    expect(boundaryPenalty('또한', '친구가')).toBe(60);
    expect(boundaryPenalty('그러나.', '친구가')).toBe(0);
  });

  it.each([
    ['끝났다.”', 'final'],
    ['걸어가려고', 'forward'],
    ['빛나도록', 'forward'],
    ['나무마다', 'particle'],
    ['바람처럼', 'particle'],
    ['길밖에', 'particle'],
    ['보다가', 'clause'],
    ['오거니와', 'clause'],
    ['같아서', 'clause'],
    ['있는데', 'clause'],
    ['하므로', 'clause'],
    ['할지라도', 'clause'],
    ['하였으나', 'clause'],
    ['길가', 'particle'],
    ['나무와', 'particle'],
    ['다', 'other'],
    ['끝났다', 'final'],
    ['웃으며', 'clause'],
    ['아이들은', 'particle'],
    ['나무', 'other'],
    ['123', 'other'],
  ])('classifies %s as %s', (word, expected) => {
    expect(classifyEnding(word)).toBe(expected);
  });

  it('keeps the original penalties, quotation, parallelism, and dependent-word adjustments', () => {
    expect(boundaryPenalty('끝났다.', '구름이')).toBe(0);
    expect(boundaryPenalty('끝났다', '하시니라')).toBe(14);
    expect(boundaryPenalty('높이나', '깊이나')).toBe(14);
    expect(boundaryPenalty('걸어가려고', '나왔다')).toBe(95);
    expect(boundaryPenalty('다른', '이야기')).toBe(80);
    expect(boundaryPenalty('그의', '이야기')).toBe(100);
    expect(boundaryPenalty('자를', '수')).toBe(100);
    expect(boundaryPenalty('나무', '것')).toBe(70);
    expect(boundaryPenalty('나무', '것들이많았다')).toBe(45);
    expect([0, 14, 45, 80, 95].map(penaltyLabel)).toEqual([
      '문장끝',
      '절경계',
      '어절',
      '조사뒤',
      '약함',
    ]);
  });

  it('retains UTF-16 offsets for whitespace tokens', () => {
    expect(tokenize(' 가나\t다😀 ')).toEqual([
      {text: '가나', start: 1, end: 3},
      {text: '다😀', start: 4, end: 7},
    ]);
  });

  it.each(['백이십칠', '이십삼', '백이십칠,'])(
    'adds the determiner penalty after %s',
    numeral => {
      expect(boundaryPenalty(numeral, '고을')).toBe(PENALTY_WORD + 35);
    },
  );

  it('caps the combined penalties after 백이십칠 before 지방', () => {
    expect(boundaryPenalty('백이십칠', '지방')).toBe(PENALTY_MAX);
  });

  it.each([
    ['이십삼일에', '고을', PENALTY_PARTICLE],
    ['이', '사람', PENALTY_WORD + 35],
    ['일', '하다', PENALTY_WORD],
    ['백이십칠2', '고을', PENALTY_WORD],
  ])('preserves the penalty for %s | %s', (left, right, penalty) => {
    expect(boundaryPenalty(left, right)).toBe(penalty);
  });
});
