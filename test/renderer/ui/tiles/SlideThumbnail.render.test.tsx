import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import type {LabelColor} from '@core/labels/colors';
import {describe, expect, it, vi} from 'vitest';
import {SlideThumbnail, ThumbnailGrid} from '@renderer/ui/tiles/SlideThumbnail';
import styles from '@renderer/ui/tiles/SlideThumbnail.module.css';
import badge from '@renderer/ui/tiles/SlideTransitionMark.module.css';

const inkRenders = vi.hoisted((): string[] => []);

vi.mock('@renderer/ui/labels/labelInk', () => ({
  labelInk: (color: string): Record<string, string> => {
    inkRenders.push(color);
    return {};
  },
}));

const colors: readonly LabelColor[] = [
  '#5FB8C2',
  '#8FBF7A',
  '#D6B35F',
  '#A99AE0',
];

function SongGrid(): JSX.Element {
  const [selected, setSelected] = useState(0);
  return (
    <ThumbnailGrid
      workspace="prep"
      label="슬라이드"
      columns={colors.length}
      selected={selected}
      onSelect={setSelected}
    >
      {colors.map((color, index) => (
        <SlideThumbnail
          key={color}
          number={index + 1}
          label={`label ${index + 1}`}
          labelColor={color}
          selected={index === selected}
        />
      ))}
    </ThumbnailGrid>
  );
}

describe('ThumbnailGrid rendering', () => {
  it('redraws only the thumbnails whose selection changed', async () => {
    render(<SongGrid />);
    inkRenders.length = 0;
    await userEvent.click(screen.getByRole('option', {name: '3 label 3'}));
    expect(inkRenders.toSorted()).toEqual(['#5FB8C2', '#D6B35F']);
  });
});

describe('slide transition mark', () => {
  it('keeps the same tile and band when a marked slide goes live', () => {
    const props = {
      number: 3,
      label: 'Verse',
      labelColor: colors[0],
      hotKey: 'KeyA',
      transition: {kind: 'wipe', sec: 0.5},
    } as const;
    const {rerender} = render(<SlideThumbnail {...props} selected />);
    const tile = screen.getByRole('option');
    const band = tile.querySelector(`.${styles.band}`);
    const mark = screen.getByRole('img', {name: '개별 전환 설정'});
    expect(tile.getAttribute('data-state')).toBeNull();
    expect(tile.className).toBe(styles.thumb);
    expect(mark.title).toBe('개별 전환 설정');
    expect(mark.querySelector('svg')?.getAttribute('fill')).toBe(
      'currentColor',
    );
    expect(band?.lastElementChild).toBe(mark);
    expect(mark.previousElementSibling?.textContent).toBe('Verse');
    expect(tile.querySelector(`.${styles.canvas} [role="img"]`)).toBeNull();
    expect(screen.getByText('A').className.split(' ')).toContain(badge.badge);
    rerender(<SlideThumbnail {...props} selected live />);
    expect(screen.getByRole('option')).toBe(tile);
    expect(tile.getAttribute('data-state')).toBe('live');
    expect(tile.querySelector(`.${styles.band}`)).toBe(band);
    expect(tile.style.width).toBe('');
    expect(tile.style.height).toBe('');
  });
  it('only marks slides with a transition effect', () => {
    const {rerender} = render(<SlideThumbnail number={1} label="hymn" />);
    expect(screen.queryByRole('img')).toBeNull();
    rerender(
      <SlideThumbnail
        number={1}
        label="hymn"
        transition={{kind: 'none', sec: 0.5}}
      />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    for (const kind of ['dissolve', 'fadeThrough', 'push', 'wipe'] as const) {
      rerender(
        <SlideThumbnail
          number={1}
          label="hymn"
          transition={{kind, sec: 0.5}}
        />,
      );
      expect(screen.getByRole('img')).toBeTruthy();
    }
  });
});
