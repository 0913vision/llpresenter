import {describe, expect, it} from 'vitest';
import {draftHymnTitle} from '@renderer/features/songs/import/powerPointSong';

describe('imported hymn draft name', () => {
  it('uses the hymnal title when the title slide gives only the number', () => {
    expect(draftHymnTitle({lines: ['새찬송가 91장']})).toBe(
      '슬픈 마음 있는 사람',
    );
    expect(draftHymnTitle({lines: ['새찬송가 91장', '다른 제목']})).toBe(
      '다른 제목',
    );
  });
  it('does not identify an ordinary title or an invalid hymn number', () => {
    expect(draftHymnTitle({lines: ['다른 곡']})).toBeUndefined();
    expect(draftHymnTitle({lines: ['새찬송가 999장']})).toBeUndefined();
  });
});
