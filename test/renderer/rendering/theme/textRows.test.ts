import {afterEach, describe, expect, it} from 'vitest';
import {CONT_MARKER, contSizeOf} from '@core/bible';
import type {ThemeTextStyle} from '@core/schema/screens/theme';
import {
  sizeRows,
  bulletClass,
  wrappedRows,
  writeRows,
  type RowsText,
} from '@renderer/rendering/theme/textRows';

const STYLE: ThemeTextStyle = {
  font: 'Invented Sans',
  weight: 700,
  size: 80,
  color: '#ffffff',
  lineHeight: 1.2,
  tracking: 2,
  align: 'center',
  vAlign: 'middle',
};

function rows(more: Partial<RowsText> = {}): RowsText {
  return {
    text: '',
    style: STYLE,
    width: 1600,
    wrap: 'normal',
    continued: false,
    ...more,
  };
}

function written(more: Partial<RowsText>): HTMLElement {
  const block = document.createElement('div');
  writeRows(block, rows(more));
  return block;
}

function texts(block: HTMLElement): Array<string | null> {
  return [...block.children].map(row => row.textContent);
}

describe('writeRows', () => {
  it('gives each outer blank line a full row at the text line height', () => {
    const block = written({text: '\n가\n\n'});
    expect(texts(block)).toEqual(['\u00a0', '가', '\u00a0', '\u00a0']);
    expect(block.style.lineHeight).toBe(String(STYLE.lineHeight));
  });

  it('leaves empty paragraphs unmarked in output', () => {
    const block = written({
      text: 'First\n\nLast\n',
      style: {...STYLE, bullets: true},
    });
    expect([...block.children].map(row => row.className)).toEqual([
      bulletClass,
      '',
      bulletClass,
      '',
    ]);
  });

  it('writes one row for each paragraph, and keeps an empty one as a row', () => {
    const block = written({text: '주 하나님\r\n\n지으신 모든 세계'});
    expect(texts(block)).toEqual(['주 하나님', ' ', '지으신 모든 세계']);
    expect(block.style.lineHeight).toBe('1.2');
    expect(block.style.fontWeight).toBe('700');
    expect(block.style.letterSpacing).toBe('2px');
    expect(block.dataset['wrap']).toBe('normal');
  });

  it('marks a text that goes on on the next slide after its last row, leaving that row empty', () => {
    const block = written({text: '태초에\n', continued: true});
    const last = block.lastElementChild;
    expect(texts(block)).toEqual(['태초에', CONT_MARKER]);
    expect(last?.querySelector('[data-continuation]')?.textContent).toBe(
      CONT_MARKER,
    );
  });

  it('sets the bullet of a bulleted text, and takes it away again', () => {
    const block = written({text: '광고\n', style: {...STYLE, bullets: true}});
    expect(block.style.getPropertyValue('--bullet-indent')).not.toBe('');
    writeRows(block, rows({text: '광고'}));
    expect(block.style.getPropertyValue('--bullet-indent')).toBe('');
  });

  it('spaces a short text by its own tracking, indented by the difference when centered', () => {
    const short = {...STYLE, short: {letters: 4, tracking: 10}};
    const amen = written({text: '아 멘', style: short});
    expect(amen.style.letterSpacing).toBe('10px');
    expect(amen.style.textIndent).toBe('8px');

    const left = written({text: '아멘', style: {...short, align: 'left'}});
    expect(left.style.textIndent).toBe('0px');

    const long = written({text: '할렐루야 아멘', style: short});
    expect(long.style.letterSpacing).toBe('2px');

    const named = written({
      text: '할렐루야',
      style: {
        ...STYLE,
        short: {letters: 2, tracking: 10, texts: {할렐루야: 5}},
      },
    });
    expect(named.style.letterSpacing).toBe('5px');
    expect(named.style.textIndent).toBe('0px');
  });
});

describe('sizeRows', () => {
  it('sizes the text and its continuation mark, and says whether rows may wrap', () => {
    const block = written({text: '태초에', continued: true});
    sizeRows(block, 72, true);
    expect(block.style.fontSize).toBe('72px');
    expect(block.dataset['keepRows']).toBe('true');
    const marker = block.querySelector<HTMLElement>('[data-continuation]');
    expect(marker?.style.fontSize).toBe(`${contSizeOf({size: 72})}px`);
  });
});

describe('wrappedRows', () => {
  const original = Object.getOwnPropertyDescriptor(
    Range.prototype,
    'getClientRects',
  );
  afterEach(() => {
    if (original === undefined) {
      Reflect.deleteProperty(Range.prototype, 'getClientRects');
    } else Object.defineProperty(Range.prototype, 'getClientRects', original);
  });

  /** Lays letters out `perRow` to a row, 100 px apart; spaces take no room at a row's end. */
  function layOut(perRow: number): void {
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value(this: Range) {
        const at = this.startOffset;
        const top = Math.floor(at / perRow) * 100;
        return [{top, bottom: top + 90, width: 40, height: 90}];
      },
    });
  }

  it('reads the rows a paragraph wrapped into, without the spaces at their ends', () => {
    layOut(5);
    const block = written({text: '만복의 근원 하나님\n찬송'});
    expect(wrappedRows(block)).toEqual(['만복의 근', '원 하나님', '찬송']);
  });
});

it('hangs scaled paragraphs under their own markers and hides leading tabs', () => {
  const text = 'One\n\tTwo\n\t\t\tThree\n\t\n\tA\tB';
  const block = written({
    text,
    style: {
      ...STYLE,
      bullets: true,
      levels: [
        {indent: 40, bullet: 'dash', scale: 0.8},
        {indent: 50, bullet: 'square', scale: 0.6},
      ],
    },
  });
  const rows = [...block.querySelectorAll<HTMLElement>('div')];
  expect(texts(block)).toEqual(['One', 'Two', 'Three', '\u00a0', 'A\tB']);
  expect(rows.map(row => row.style.marginLeft)).toEqual([
    '',
    '40px',
    '90px',
    '40px',
    '40px',
  ]);
  expect(rows.map(row => row.style.fontSize)).toEqual([
    '',
    '80%',
    '60%',
    '80%',
    '80%',
  ]);
  expect(rows[1]?.dataset['bulletShape']).toBe('dash');
  expect(rows[2]?.dataset['bulletShape']).toBe('square');
  expect(rows[2]?.className).toBe(bulletClass);
  expect(rows[3]?.className).toBe('');
  expect(texts(written({text, style: STYLE}))).toEqual([
    'One',
    '\tTwo',
    '\t\t\tThree',
    '\t',
    '\tA\tB',
  ]);
});

it('uses a hollow second marker at the same size and centre as the discs', () => {
  const block = written({
    text: 'One\n\tTwo\n\t\tThree',
    style: {...STYLE, bullets: true},
  });
  const [first, second, third] = block.children;
  expect(first?.className).toBe(bulletClass);
  expect(second?.className).toBe(bulletClass);
  expect(second?.getAttribute('data-bullet-shape')).toBe('circle');
  expect(third?.getAttribute('data-bullet-shape')).toBe('disc');
  expect(second?.getAttribute('style')).toContain('font-size: 100%');
  expect(third?.getAttribute('style')).toContain('font-size: 100%');
  expect(block.style.getPropertyValue('--bullet-size')).toBe(`${20 / 86}em`);
  expect(block.style.getPropertyValue('--bullet-top')).toBe(`${56 / 86}em`);
  expect(block.style.getPropertyValue('--bullet-pixel')).toBe('1px');
});
