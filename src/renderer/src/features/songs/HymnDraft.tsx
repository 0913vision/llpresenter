import type {JSX} from 'react';
import {hymnTitle} from '@core/hymns';
import {HYMN_COUNTS, type Hymnal} from '@core/schema/songs/hymn';
import {SONG_THEME_IDS} from '@core/theme';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {editSong, useSongDraft} from './draft';

const OPTIONS = [
  {value: 'none', label: '없음'},
  {value: 'new', label: '새찬송가'},
  {value: 'unified', label: '통일찬송가'},
] as const;

type Kind = 'none' | Hymnal;

/** Temporary song-level hymn controls for the design review. */
export function HymnDraft(): JSX.Element | null {
  const draft = useSongDraft(view => view.draft);
  const slide = draft?.song.slides[0];
  if (draft === null || slide === undefined) return null;
  const hymn = slide.hymn;
  const kind: Kind = hymn?.hymnal ?? 'none';
  const set = (next: Kind, number: number): void => {
    editSong(song => {
      const first = song.slides[0];
      if (first === undefined) return song;
      const {hymn: _hymn, ...rest} = first;
      if (next === 'none') {
        return {
          ...song,
          slides: [
            {...rest, theme: SONG_THEME_IDS.dark.title},
            ...song.slides.slice(1),
          ],
        };
      }
      const value = {hymnal: next, number: Math.min(number, HYMN_COUNTS[next])};
      const title = song.title === '새 곡' ? hymnTitle(value) : song.title;
      const texts = song.title === '새 곡' ? {} : first.texts;
      return {
        ...song,
        title,
        slides: [
          {...rest, hymn: value, texts, theme: SONG_THEME_IDS.dark.hymnTitle},
          ...song.slides.slice(1),
        ],
      };
    });
  };
  return (
    <>
      <span>찬송가</span>
      <SegmentedControl
        label="찬송가 종류"
        options={OPTIONS}
        value={kind}
        onChange={value => set(value, hymn?.number ?? 1)}
        disabled={draft.document?.access === 'readOnly'}
      />
      {hymn === undefined ? null : (
        <NumberField
          aria-label="장 번호"
          value={hymn.number}
          min={1}
          max={HYMN_COUNTS[hymn.hymnal]}
          unit="장"
          updateOn="commit"
          onChange={number => set(hymn.hymnal, number)}
        />
      )}
    </>
  );
}
