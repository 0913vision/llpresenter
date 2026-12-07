import {describe, expect, it} from 'vitest';
import {SONG_THEME_IDS} from '@core/theme';
import {song} from '@fixtures/core/songs/blockFixtures';
import {withDraftHymn} from '@renderer/features/songs/HymnDraft';

const base = song();
const first = base.slides[0];
if (first === undefined) throw new Error('Missing title slide');
const draft = {
  ...base,
  title: '새 곡',
  slides: [
    {...first, texts: {제목: '새 곡', 부제: 'keep'}},
    ...base.slides.slice(1),
  ],
};

describe('song hymn draft', () => {
  it('fills the hymnal title and keeps unrelated slide text', () => {
    const next = withDraftHymn(draft, 'new', 91);
    expect(next.title).toBe('슬픈 마음 있는 사람');
    expect(next.slides[0]?.hymn).toEqual({hymnal: 'new', number: 91});
    expect(next.slides[0]?.theme).toBe(SONG_THEME_IDS.dark.hymnTitle);
    expect(next.slides[0]?.texts).toEqual({
      제목: '슬픈 마음 있는 사람',
      부제: 'keep',
    });
    expect(withDraftHymn(next, 'new', 518).title).toBe('기쁜 소리 들리니');
    expect(withDraftHymn(next, 'none', 91).slides[0]?.texts['제목']).toBe(
      '슬픈 마음 있는 사람',
    );
  });
  it('does not change a missing slide or an invalid number', () => {
    expect(withDraftHymn({...draft, slides: []}, 'new', 91).slides).toEqual([]);
    expect(withDraftHymn(draft, 'new', 0)).toBe(draft);
    expect(withDraftHymn(draft, 'new', 646)).toBe(draft);
  });
});
