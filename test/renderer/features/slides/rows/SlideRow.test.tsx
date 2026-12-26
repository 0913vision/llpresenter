import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {lyricsSlide, slideOf, verseOf} from '@fixtures/core/slides';
import {slideTiles, type SlideSource} from '@core/slides';
import {SlideRow} from '@renderer/features/slides/rows/SlideRow';
import {ShowTiles} from '@renderer/features/presentation/grid/ShowTiles';
import styles from '@renderer/ui/tiles/SlideThumbnail.module.css';

vi.mock('@renderer/pictures/TilePicture', async importOriginal => {
  const original =
    await importOriginal<typeof import('@renderer/pictures/TilePicture')>();
  return {
    ...original,
    TilePicture: () => null,
    useMissingFileOf: () => () => undefined,
  };
});
vi.mock('@renderer/session/show/show', () => ({outputTile: vi.fn()}));
vi.mock('@renderer/features/slides/deckSelection', () => ({
  selectInDeck: vi.fn(),
}));
vi.mock('@renderer/features/slides/texts/SlideTextField', () => ({
  SlideTextField: () => null,
}));

const source = {kind: 'song', title: 'Song'} as const;
const slides = [
  lyricsSlide(1, 'One', {transition: {kind: 'push', sec: 1}, hotKey: 'KeyA'}),
  lyricsSlide(2, 'Two', {transition: {kind: 'none', sec: 1}}),
];
const tiles = slideTiles(slides, source);

function expectSingleBadge() {
  const mark = screen.getByRole('img', {name: '개별 전환 설정'});
  expect(mark.closest(`.${styles.band}`)?.lastElementChild).toBe(mark);
  expect(mark.previousElementSibling?.textContent).toBe('1');
  expect(screen.getByText('A')).toBeTruthy();
}

describe('per-slide transitions', () => {
  it('passes each slide transition to the Show grid', () => {
    render(
      <ShowTiles
        itemId="item"
        tiles={tiles}
        start={0}
        end={2}
        numberOffset={0}
        columns={2}
        tileWidth={240}
        live={0}
        progress={undefined}
        onMenu={vi.fn()}
        className={undefined}
      />,
    );
    expectSingleBadge();
  });

  it.each(['grid', 'list'])('marks the number band in the Prep %s', view => {
    renderPrep(view, tiles, source);
    expectSingleBadge();
  });
});

it('shows an automatic verse caption and respects an explicit label in Prep', () => {
  const bible = {kind: 'bible', title: '창세기 1:1-2'} as const;
  renderPrep(
    'grid',
    slideTiles(
      [
        slideOf(1, 'scripture', {verse: verseOf(1)}),
        slideOf(2, 'scripture', {verse: verseOf(2), label: '봉독'}),
      ],
      bible,
    ),
    bible,
  );
  expect(screen.getByText('창1:1')).toBeTruthy();
  expect(screen.getByText('봉독')).toBeTruthy();
  expect(screen.queryByText('창1:2')).toBeNull();
});

function renderPrep(
  view: string,
  tiles: ReturnType<typeof slideTiles>,
  source: SlideSource,
) {
  render(
    <>
      {tiles.map((tile, index) => (
        <SlideRow
          key={tile.slide.id}
          tile={tile}
          tiles={tiles}
          index={index}
          deck={{
            id: 'deck',
            source,
            slides: tiles.map(tile => tile.slide),
            item: undefined,
            readOnly: true,
            canUndo: false,
            canRedo: false,
            edit: vi.fn(),
            replay: vi.fn(),
          }}
          theme={undefined}
          boxes={[]}
          selected={false}
          focused={false}
          caret={false}
          grid={view === 'grid'}
          column={0}
          style={{}}
          labelOpen={false}
          onLabel={vi.fn()}
          onHeight={vi.fn()}
        />
      ))}
    </>,
  );
}
