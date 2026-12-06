import {describe, expect, it} from 'vitest';
import {exactBibleBook, liveChapterCount, withLiveBible} from '@core/bible';

describe('live translations', () => {
  it('includes each requested translation once and preserves a selected default', () => {
    const list = withLiveBible([]);
    expect(list.map(translation => translation.name)).toEqual([
      '개역개정 (실시간)',
      '개역한글 (실시간)',
      '표준새번역 (실시간)',
      '공동번역 (실시간)',
    ]);
    const han = list.find(translation => translation.id === 'bsk-han');
    if (!han) throw Error('Missing HAN');
    const withDefault = withLiveBible([{...han, default: true}]);
    expect(withDefault).toHaveLength(4);
    expect(withDefault[0]).toMatchObject({id: 'bsk-han', default: true});
  });

  it('uses 공동번역 chapter limits and printed book names', () => {
    expect(liveChapterCount('bsk-cog', 29)).toBe(4);
    expect(liveChapterCount('bsk-cog', 39)).toBe(3);
    expect(liveChapterCount('bsk-gae', 29)).toBe(3);
    expect(liveChapterCount('bsk-gae', 39)).toBe(4);
    expect(liveChapterCount('bsk-cog', 67)).toBeUndefined();
    expect(exactBibleBook('마르코의 복음서')?.id).toBe(41);
  });
});
