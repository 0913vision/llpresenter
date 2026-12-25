import {DEFAULT_LEVELS, type ThemeTextStyle} from '@core/schema/screens/theme';
import {CONT_MARKER, contSizeOf} from '@core/bible';
import {fontFamilyFor} from '../fontFamily';
import styles from './theme.module.css';

/** The text of one element, as it is drawn and measured. */
export interface RowsText {
  readonly text: string;
  readonly style: ThemeTextStyle;
  readonly width: number;
  readonly wrap: 'normal' | 'balance';
  /** The text goes on on the next slide. */
  readonly continued: boolean;
}

/** The church's bullet, in shares of the size of its text. */
export const bulletClass = styles.bullet ?? '';
const BULLET: Readonly<Record<string, string>> = {
  '--bullet-indent': `${107 / 86}em`,
  '--bullet-top': `${56 / 86}em`,
  '--bullet-left': `${19 / 86}em`,
  '--bullet-size': `${20 / 86}em`,
};

const NO_BREAK_SPACE = ' ';

/** The tracking of a text, which a theme may set apart for short ones. */
function trackingOf(
  style: ThemeTextStyle,
  text: string,
): {readonly tracking: number; readonly indent: number} {
  const {short, tracking} = style;
  if (short === undefined) return {tracking, indent: 0};
  const letters = text.replace(/\s/gu, '');
  const named = short.texts?.[letters];
  if (named !== undefined) return {tracking: named, indent: 0};
  const count = Array.from(letters).length;
  if (count === 0 || count > short.letters) return {tracking, indent: 0};
  return {
    tracking: short.tracking,
    indent: style.align === 'center' ? short.tracking - tracking : 0,
  };
}

/** Geometry shared by drawing, fitting and the editing caret. */
export function paragraphStyle(style: ThemeTextStyle, paragraph: string) {
  const tabs = /^\t*/u.exec(paragraph)?.[0].length ?? 0;
  const level = style.bullets ? Math.min(tabs, 2) : 0;
  const second = style.levels?.[0] ?? DEFAULT_LEVELS[0];
  const third = style.levels?.[1] ?? DEFAULT_LEVELS[1];
  const settings = level === 2 ? third : level === 1 ? second : undefined;
  return {
    text: paragraph.slice(style.bullets ? tabs : 0),
    scale: settings?.scale ?? 1,
    bullet: settings?.bullet ?? 'disc',
    indent:
      level === 2 ? second.indent + third.indent : (settings?.indent ?? 0),
    level,
  };
}

/** Sets everything about a text but its size and place. */
export function writeRows(block: HTMLElement, rows: RowsText): void {
  const {style, text, continued} = rows;
  const {tracking, indent} = trackingOf(style, text);
  block.className = styles.rows ?? '';
  Object.assign(block.style, {
    tabSize: style.bullets
      ? `${(style.levels?.[0] ?? DEFAULT_LEVELS[0]).indent}px`
      : '3',
    fontFamily: fontFamilyFor(style.font),
    fontWeight: String(style.weight),
    lineHeight: String(style.lineHeight),
    letterSpacing: `${tracking}px`,
    textIndent: `${indent}px`,
    textAlign: style.align,
    color: style.color,
    textShadow: shadowOf(style),
    webkitTextStroke:
      style.outline?.on === true
        ? `${style.outline.width}px ${style.outline.color}`
        : '',
  });
  block.dataset['wrap'] = rows.wrap;
  for (const [name, value] of Object.entries(BULLET)) {
    if (style.bullets === true) block.style.setProperty(name, value);
    else block.style.removeProperty(name);
  }
  if (style.bullets) {
    block.style.setProperty(
      '--bullet-pixel',
      `${1 / window.devicePixelRatio}px`,
    );
  } else block.style.removeProperty('--bullet-pixel');
  const paragraphs = text.split(/\r?\n/u);
  block.replaceChildren(
    ...paragraphs.map((paragraph, index) => {
      const row = document.createElement('div');
      const {
        text: body,
        level,
        indent: inset,
        scale,
        bullet,
      } = paragraphStyle(style, paragraph);
      if (level > 0) {
        row.style.fontSize = `${scale * 100}%`;
        row.style.marginLeft = `${inset}px`;
        row.dataset['bulletShape'] = bullet;
      }
      const last = index === paragraphs.length - 1;
      row.textContent =
        body === '' && !(continued && last) ? NO_BREAK_SPACE : body;
      if (style.bullets === true && body.trim() !== '') {
        row.className = bulletClass;
      }
      if (continued && last) {
        const marker = document.createElement('span');
        marker.dataset['continuation'] = '';
        marker.textContent = CONT_MARKER;
        row.append(marker);
      }
      return row;
    }),
  );
}

function shadowOf({shadow}: ThemeTextStyle): string {
  if (shadow?.on !== true) return '';
  const angle = (shadow.angle * Math.PI) / 180;
  const x = Math.cos(angle) * shadow.distance;
  const y = Math.sin(angle) * shadow.distance;
  return `${x}px ${y}px ${shadow.blur}px color-mix(in srgb, ${shadow.color} ${shadow.opacity}%, transparent)`;
}

/** Sets the size of a written text, and whether its rows may wrap. */
export function sizeRows(
  block: HTMLElement,
  size: number,
  keepRows: boolean,
): void {
  block.style.fontSize = `${size}px`;
  block.dataset['keepRows'] = String(keepRows);
  for (const marker of block.querySelectorAll<HTMLElement>(
    '[data-continuation]',
  )) {
    marker.style.fontSize = `${contSizeOf({size})}px`;
  }
}

/** The rows a written text takes, as they wrapped. */
export function wrappedRows(block: HTMLElement): readonly string[] {
  return [...block.children].flatMap(rowTexts);
}

/** The letters of a row with where they ended up, in order. */
function* lettersOf(row: Element): Iterable<{
  readonly letter: string;
  readonly rect: DOMRect | undefined;
}> {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let at = 0;
    for (const letter of node.textContent ?? '') {
      range.setStart(node, at);
      at += letter.length;
      range.setEnd(node, at);
      yield {letter, rect: range.getClientRects()[0]};
    }
  }
}

function rowTexts(row: Element): string[] {
  const rows: string[] = [];
  let line = '';
  let bottom: number | undefined;
  for (const {letter, rect} of lettersOf(row)) {
    if (rect !== undefined && rect.width > 0 && rect.height > 0) {
      if (bottom !== undefined && rect.top >= bottom - 2) {
        rows.push(line.trimEnd());
        line = '';
      }
      bottom = rect.bottom;
    }
    line += letter;
  }
  rows.push(line.trimEnd());
  return rows;
}
