import {describe, expect, it, vi} from 'vitest';
import {SONG_THEME_IDS} from '@core/theme';
import {song} from '@fixtures/core/songs/blockFixtures';
import {withDraftHymn} from '@renderer/features/songs/HymnDraft';
import {editingSong} from '@renderer/features/songs/songDraftModel';
import {draftHymnChange} from '@renderer/features/slides/inspector/HymnGroup';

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
  it('shows the hymnal title in an empty title field and preserves an override', () => {
    vi.stubEnv('VITE_HYMN_DRAFT', '1');
    try {
      const hymn = withDraftHymn(draft, 'new', 91);
      const titleSlide = hymn.slides[0];
      if (titleSlide === undefined) throw new Error('Missing title slide');
      const empty = {
        ...hymn,
        slides: [{...titleSlide, texts: {}}, ...hymn.slides.slice(1)],
      };
      const custom = {
        ...hymn,
        slides: [
          {...titleSlide, texts: {제목: '다른 제목'}},
          ...hymn.slides.slice(1),
        ],
      };
      expect(editingSong(empty).slides[0]?.texts['제목']).toBe(
        '슬픈 마음 있는 사람',
      );
      expect(editingSong(custom).slides[0]?.texts['제목']).toBe('다른 제목');
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('updates an automatic title when the inspector changes the hymn but keeps a custom title', () => {
    const slide = withDraftHymn(draft, 'new', 91).slides[0];
    if (slide === undefined) throw new Error('Missing title slide');
    expect(
      draftHymnChange(slide, {hymnal: 'new', number: 518}).texts['제목'],
    ).toBe('기쁜 소리 들리니');
    expect(
      draftHymnChange(
        {...slide, texts: {제목: '다른 제목'}},
        {hymnal: 'new', number: 518},
      ).texts['제목'],
    ).toBe('다른 제목');
  });
});
