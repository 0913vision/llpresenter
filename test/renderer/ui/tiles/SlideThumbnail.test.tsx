import {readFileSync} from 'node:fs';
import styles from '@renderer/ui/tiles/SlideThumbnail.module.css';
import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {CLICK_FOCUS_SELECTOR} from '@renderer/ui/lists/selection/clickFocus';
import {
  formatSlideHotKey,
  SlideThumbnail,
  ThumbnailGrid,
  thumbnailName,
} from '@renderer/ui/tiles/SlideThumbnail';
import {missingFileText} from '@renderer/ui/tiles/MissingFile';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';

afterEach(resetTooltips);

const COLUMNS = 3;
const SLIDE_COUNT = 7;
const lyrics = '만복의 근원 하나님\n온 백성 찬송 드리고';

interface SongGridProps {
  readonly workspace: ListWorkspace;
  readonly initial?: number;
  readonly onOutput?: (index: number) => void;
  readonly onSelect?: (index: number) => void;
}

function OutsideSelection({
  selected,
}: {
  readonly selected: number;
}): JSX.Element {
  return (
    <>
      <button type="button">밖</button>
      <ThumbnailGrid
        label="슬라이드"
        columns={COLUMNS}
        selected={selected}
        workspace="show"
        onSelect={() => {}}
        onOutput={() => {}}
      >
        {Array.from({length: SLIDE_COUNT}, (_, index) => (
          <SlideThumbnail
            key={index}
            number={index + 1}
            text={`${index + 1}번째 줄`}
            selected={index === selected}
          />
        ))}
      </ThumbnailGrid>
    </>
  );
}

function SongGrid({
  workspace,
  initial,
  onOutput = () => {},
  onSelect = () => {},
}: SongGridProps): JSX.Element {
  const [selected, setSelected] = useState<number | undefined>(initial);
  const select = (index: number): void => {
    setSelected(index);
    onSelect(index);
  };
  const thumbnails = Array.from({length: SLIDE_COUNT}, (_, index) => (
    <SlideThumbnail
      key={index}
      number={index + 1}
      text={`${index + 1}번째 줄`}
      selected={index === selected}
    />
  ));
  const common = {
    label: '슬라이드',
    columns: COLUMNS,
    selected,
    onSelect: select,
  };
  return (
    <>
      <button type="button">밖</button>
      {workspace === 'show' ? (
        <ThumbnailGrid {...common} workspace="show" onOutput={onOutput}>
          {thumbnails}
        </ThumbnailGrid>
      ) : (
        <ThumbnailGrid {...common} workspace="prep">
          {thumbnails}
        </ThumbnailGrid>
      )}
    </>
  );
}

function thumbnail(number: number): HTMLElement {
  return screen.getByRole('option', {name: `${number}, ${number}번째 줄`});
}

function selectedNumbers(): Array<string | undefined> {
  return screen
    .getAllByRole('option')
    .filter(option => option.getAttribute('aria-selected') === 'true')
    .map(option => option.getAttribute('aria-label')?.split(',')[0]);
}

function watchWindowKeys(): KeyboardEvent[] {
  const seen: KeyboardEvent[] = [];
  const listener = (event: KeyboardEvent): void => {
    seen.push(event);
  };
  window.addEventListener('keydown', listener);
  onTestFinished(() => window.removeEventListener('keydown', listener));
  return seen;
}

describe('thumbnailName', () => {
  it('reads the number, the 이름표, and the first line', () => {
    expect(
      thumbnailName({number: 2, label: '프리코러스', text: '저 천사여\n아멘'}),
    ).toBe('2 프리코러스, 저 천사여');
  });

  it('leaves out absent slide metadata', () => {
    expect(thumbnailName({number: 4, text: lyrics})).toBe(
      '4, 만복의 근원 하나님',
    );
    expect(thumbnailName({number: 3, label: '광고'})).toBe('3 광고');
    expect(thumbnailName({number: 5, text: ''})).toBe('5');
  });
});

describe('SlideThumbnail', () => {
  it('keeps the label beside the number in the live band ink', () => {
    const css = readFileSync(
      'src/renderer/src/ui/tiles/SlideThumbnail.module.css',
      'utf8',
    );
    expect(css).not.toMatch(/\[data-state~='live'\][^{]*\.label\b/);
    const liveBand = /\[data-state~='live'\] \.band\s*\{([^}]*)\}/.exec(
      css,
    )?.[1];
    expect(liveBand).toContain('color: var(--text-on-fill)');
    expect(liveBand).not.toMatch(/\b(?:margin|padding|gap)(?:-[\w-]+)?:/);
  });

  it('keeps the verse part outside the shortening reference and reads the whole caption', () => {
    const css = readFileSync(
      'src/renderer/src/ui/tiles/SlideThumbnail.module.css',
      'utf8',
    ).replaceAll('.part', `.${styles.part}`);
    render(
      <>
        <style>{css}</style>
        <SlideThumbnail number={1} label="마9:9 (2)" versePart=" (2)" />
      </>,
    );
    screen.getByRole('option', {name: '1 마9:9 (2)'});
    const reference = screen.getByText('마9:9');
    const part = reference.nextElementSibling;
    expect(part?.textContent).toBe(' (2)');
    expect(getComputedStyle(part ?? reference).whiteSpace).toBe('pre');
  });

  it('keeps a numbered name in a single caption', () => {
    render(<SlideThumbnail number={1} label="안내 (2)" />);
    expect(screen.getByText('안내 (2)').children).toHaveLength(0);
  });

  function renderOne(element: JSX.Element): HTMLElement {
    render(
      <ThumbnailGrid
        label="슬라이드"
        columns={COLUMNS}
        selected={undefined}
        workspace="prep"
        onSelect={() => {}}
      >
        {element}
      </ThumbnailGrid>,
    );
    return screen.getByRole('option');
  }

  it('writes the number and the 이름표 in the band and keeps the line breaks', () => {
    const option = renderOne(
      <SlideThumbnail
        number={2}
        label="프리코러스"
        labelColor="#8FBF7A"
        text={lyrics}
      />,
    );
    expect(option.getAttribute('aria-label')).toBe(
      '2 프리코러스, 만복의 근원 하나님',
    );
    expect(option.getAttribute('data-color')).toBe('#8FBF7A');
    expect(option.textContent).toBe(`${lyrics}2프리코러스`);
    const band = option.querySelector<HTMLElement>('[style*="--label-fill"]');
    expect(band?.textContent).toBe('2프리코러스');
    expect(band?.style.getPropertyValue('--label-fill')).toBe('#8FBF7A');
  });

  it('writes only the number for a slide without a label', () => {
    const option = renderOne(<SlideThumbnail number={4} text={lyrics} />);
    expect(option.getAttribute('data-color')).toBeNull();
    expect(option.textContent).toBe(`${lyrics}4`);
    const band = option.querySelector<HTMLElement>('[style*="--label-fill"]');
    expect(band?.textContent).toBe('4');
    expect(band?.style.getPropertyValue('--label-fill')).toBe(
      'var(--label-none)',
    );
  });

  it('formats physical hot key codes and names them in the name of the tile', () => {
    expect(formatSlideHotKey('KeyA')).toBe('A');
    expect(formatSlideHotKey('Digit1')).toBe('1');
    expect(formatSlideHotKey('F1')).toBe('F1');

    expect(
      thumbnailName({
        number: 1,
        label: '후렴',
        text: lyrics,
        hotKey: 'KeyA',
      }),
    ).toBe('1 후렴, 만복의 근원 하나님, 단축키 A');

    expect(
      thumbnailName({
        number: 2,
        hotKey: 'Digit1',
      }),
    ).toBe('2, 단축키 1');
  });

  it('shows a keycap badge, hidden from screen readers, on a slide with a hot key', () => {
    const option = renderOne(
      <SlideThumbnail number={1} label="후렴" hotKey="KeyA" text={lyrics} />,
    );
    expect(option.getAttribute('aria-label')).toBe(
      '1 후렴, 만복의 근원 하나님, 단축키 A',
    );
    const keycap = option.querySelector('span[aria-hidden="true"]');
    expect(keycap).not.toBeNull();
    expect(keycap?.textContent).toBe('A');
  });

  it('marks live, the missing file, and both in data-state', () => {
    const {rerender} = render(<SlideThumbnail number={1} live />);
    expect(screen.getByRole('option').getAttribute('data-state')).toBe('live');
    expect(screen.getByRole('option').hasAttribute('data-live-slide')).toBe(
      true,
    );
    rerender(<SlideThumbnail number={1} missingFile="D:\\광고.png" />);
    expect(screen.getByRole('option').getAttribute('data-state')).toBe(
      'warning',
    );
    expect(screen.getByRole('option').hasAttribute('data-live-slide')).toBe(
      false,
    );
    rerender(<SlideThumbnail number={1} live missingFile="D:\\광고.png" />);
    expect(screen.getByRole('option').getAttribute('data-state')).toBe(
      'live warning',
    );
    rerender(<SlideThumbnail number={1} selected />);
    expect(screen.getByRole('option').getAttribute('data-state')).toBeNull();
    expect(screen.getByRole('option').getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('draws slide media without a name of its own', () => {
    const option = renderOne(
      <SlideThumbnail number={3} media="blob:announcement" />,
    );
    expect(option.querySelector('img')?.getAttribute('src')).toBe(
      'blob:announcement',
    );
    expect(option.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('shows the warning instead of the media when the file is missing', async () => {
    const path = 'D:\\예배 미디어\\광고\\11월 1일 광고.png';
    const option = renderOne(
      <SlideThumbnail
        number={4}
        media="blob:announcement"
        missingFile={path}
      />,
    );
    expect(option.querySelector('img')).toBeNull();
    expect((await hoverForTooltip(option))?.textContent).toBe(
      missingFileText(path),
    );
    expect(missingFileText(path)).toBe(
      '파일을 찾을 수 없습니다: D:\\예배 미디어\\광고\\11월 1일 광고.png',
    );
  });

  it('has no tooltip while its file is there', async () => {
    const option = renderOne(<SlideThumbnail number={4} text={lyrics} />);
    expect(await hoverForTooltip(option)).toBeNull();
  });
});

describe('ThumbnailGrid', () => {
  it('uses the actual wrapped row when fixed-width tiles change the column count', async () => {
    const onSelect = vi.fn();
    function WrappedGrid({
      tileWidth,
    }: {
      readonly tileWidth: number;
    }): JSX.Element {
      const [selected, setSelected] = useState(0);
      return (
        <ThumbnailGrid
          label="슬라이드"
          workspace="prep"
          columns={4}
          tileWidth={tileWidth}
          selected={selected}
          onSelect={next => {
            setSelected(next);
            onSelect(next);
          }}
        >
          {[0, 1, 2, 3].map(index => (
            <SlideThumbnail
              key={index}
              number={index + 1}
              selected={selected === index}
            />
          ))}
        </ThumbnailGrid>
      );
    }
    const {rerender} = render(<WrappedGrid tileWidth={190.5} />);
    const options = screen.getAllByRole('option');
    for (const [index, option] of options.entries()) {
      Object.defineProperty(option, 'offsetTop', {
        configurable: true,
        value: index < 2 ? 0 : 100,
      });
    }
    const first = options[0];
    if (first === undefined) throw new Error('Missing first thumbnail');
    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(options[2]);
    expect(onSelect).toHaveBeenCalledWith(2);
    expect(
      screen.getByRole('listbox').style.getPropertyValue('--thumb-width'),
    ).toBe('190.5px');
    rerender(<WrappedGrid tileWidth={0} />);
    expect(
      screen.getByRole('listbox').style.getPropertyValue('--thumb-width'),
    ).toBe('');
  });

  it('sets the column count and takes focus on a click in 진행', () => {
    render(<SongGrid workspace="show" />);
    const grid = screen.getByRole('listbox', {name: '슬라이드'});
    expect(grid.style.getPropertyValue('--thumb-columns')).toBe(`${COLUMNS}`);
    expect(thumbnail(2).closest(CLICK_FOCUS_SELECTOR)).toBe(grid);
  });

  it('passes focus to the first thumbnail while none is selected', async () => {
    const user = userEvent.setup();
    render(<SongGrid workspace="prep" />);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(thumbnail(1));
  });

  describe('in 진행', () => {
    it('outputs a slide on a click and on Enter', async () => {
      const user = userEvent.setup();
      const onOutput = vi.fn<(index: number) => void>();
      render(<SongGrid workspace="show" initial={0} onOutput={onOutput} />);
      await user.click(thumbnail(3));
      expect(onOutput).toHaveBeenLastCalledWith(2);
      thumbnail(1).focus();
      await user.keyboard('{Enter}');
      expect(onOutput).toHaveBeenLastCalledWith(0);
      expect(onOutput).toHaveBeenCalledTimes(2);
    });

    it('moves up and down by a row and stops at the edges', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn<(index: number) => void>();
      render(<SongGrid workspace="show" initial={1} onSelect={onSelect} />);
      thumbnail(2).focus();
      await user.keyboard('{ArrowDown}');
      expect(selectedNumbers()).toEqual(['5']);
      expect(document.activeElement).toBe(thumbnail(5));
      await user.keyboard('{ArrowDown}');
      expect(selectedNumbers()).toEqual(['5']);
      await user.keyboard('{ArrowUp}{ArrowUp}');
      expect(selectedNumbers()).toEqual(['2']);
      expect(onSelect.mock.calls).toEqual([[4], [1]]);
    });

    it('leaves ←, →, Space, Page Up, and Page Down to the live commands', async () => {
      const user = userEvent.setup();
      const seen = watchWindowKeys();
      const onOutput = vi.fn<(index: number) => void>();
      render(<SongGrid workspace="show" initial={1} onOutput={onOutput} />);
      thumbnail(2).focus();
      await user.keyboard('{ArrowRight}{ArrowLeft}{ }{PageDown}{PageUp}');
      expect(seen.map(event => [event.key, event.defaultPrevented])).toEqual([
        ['ArrowRight', false],
        ['ArrowLeft', false],
        [' ', false],
        ['PageDown', false],
        ['PageUp', false],
      ]);
      expect(selectedNumbers()).toEqual(['2']);
      expect(onOutput).not.toHaveBeenCalled();
    });

    it('lets keys with a modifier pass', async () => {
      const user = userEvent.setup();
      const seen = watchWindowKeys();
      render(<SongGrid workspace="show" initial={1} />);
      thumbnail(2).focus();
      await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
      expect(seen.at(-1)?.defaultPrevented).toBe(false);
      expect(selectedNumbers()).toEqual(['2']);
    });

    it('moves focus when an external selection changes', () => {
      const {rerender} = render(<OutsideSelection selected={0} />);
      thumbnail(1).focus();
      rerender(<OutsideSelection selected={6} />);
      expect(document.activeElement).toBe(thumbnail(7));
    });

    it('leaves focus outside the grid where it is', () => {
      const {rerender} = render(<OutsideSelection selected={0} />);
      const outside = screen.getByRole('button', {name: '밖'});
      outside.focus();
      rerender(<OutsideSelection selected={6} />);
      expect(document.activeElement).toBe(outside);
    });
  });

  describe('in 준비', () => {
    it('selects on a click, on Enter, and on Space', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn<(index: number) => void>();
      render(<SongGrid workspace="prep" onSelect={onSelect} />);
      await user.click(thumbnail(3));
      thumbnail(6).focus();
      await user.keyboard('{Enter}');
      thumbnail(4).focus();
      await user.keyboard(' ');
      expect(onSelect.mock.calls).toEqual([[2], [5], [3]]);
    });

    it('moves with every arrow key', async () => {
      const user = userEvent.setup();
      render(<SongGrid workspace="prep" initial={0} />);
      thumbnail(1).focus();
      await user.keyboard('{ArrowRight}');
      expect(selectedNumbers()).toEqual(['2']);
      await user.keyboard('{ArrowDown}');
      expect(selectedNumbers()).toEqual(['5']);
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(thumbnail(4));
      await user.keyboard('{ArrowUp}{ArrowLeft}{ArrowLeft}');
      expect(selectedNumbers()).toEqual(['1']);
    });
  });
});
