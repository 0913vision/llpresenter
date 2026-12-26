import {normalizeSlideText} from '@core/common/slideText';
import {rendererErrorEntry} from '@core/schema/app/ipcPayloads';
import type {ThemeTextElement} from '@core/schema/screens/theme';
import {THEME_CANVAS} from '@core/schema/screens/screens';
import {paragraphStyle, writeRows} from '@renderer/rendering/theme/textRows';
import {joinInnerRows} from '@renderer/rendering/theme/shownTexts';

/** A drawn element that represents one editable slide text. */
export interface PictureBox {
  readonly element: ThemeTextElement;
  readonly name: string;
}

const BOX_NODE = '[data-theme-element][data-kind="text"]';

interface FieldPlacement {
  readonly field: HTMLTextAreaElement;
  readonly picture: PictureBox;
  readonly slide: string;
  readonly theme: string;
  readonly screen: string;
  readonly overrides: boolean;
  readonly refresh: (node: HTMLElement | undefined) => void;
}

const reported = new Set<string>();

function metrics(node: HTMLElement, style: CSSStyleDeclaration) {
  const {left, top, width, height} = node.getBoundingClientRect();
  const size = parseFloat(style.fontSize) || 0;
  const line = parseFloat(style.lineHeight) || 0;
  return {
    left,
    top,
    width,
    height,
    size,
    lineHeight: style.lineHeight.endsWith('px') ? line : line * size,
    spacing: parseFloat(style.letterSpacing) || 0,
  };
}

function matches(
  a: ReturnType<typeof metrics>,
  b: ReturnType<typeof metrics>,
): boolean {
  const keys: ReadonlyArray<keyof typeof a> = [
    'left',
    'top',
    'width',
    'height',
    'size',
    'lineHeight',
    'spacing',
  ];
  return keys.every(key => Math.abs(a[key] - b[key]) <= 1);
}

/** One host owns the marks and the open field across picture replacements. */
export class PictureGeometry {
  private host: HTMLElement | undefined;
  private boxes: ReadonlyMap<string, PictureBox> = new Map();
  private placement: FieldPlacement | undefined;

  observe(
    host: HTMLElement,
    boxes: ReadonlyMap<string, PictureBox>,
  ): () => void {
    this.host = host;
    this.boxes = boxes;
    const resize = new ResizeObserver(this.measure);
    resize.observe(host);
    const observer = new MutationObserver(records => {
      if (
        records.some(
          record =>
            record.target instanceof Element &&
            (record.target.closest('[data-theme-view]') !== null ||
              [...record.addedNodes, ...record.removedNodes].some(
                node =>
                  node instanceof Element &&
                  (node.matches('[data-theme-view]') ||
                    node.querySelector('[data-theme-view]') !== null),
              )),
        )
      ) {
        this.measure();
      }
    });
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'style'],
    });
    this.measure();
    return () => {
      observer.disconnect();
      resize.disconnect();
      this.host = undefined;
    };
  }

  bind(placement: FieldPlacement): () => void {
    this.placement = placement;
    this.measure();
    return () => {
      this.placement = undefined;
    };
  }

  readonly measure = (): void => {
    const {host, placement} = this;
    if (!host) return;
    markPictureBoxes(host, this.boxes);
    if (!placement) return;
    const {
      field,
      picture: {element, name},
      slide,
      theme,
      screen,
      overrides,
      refresh,
    } = placement;
    let drawn: ReturnType<typeof metrics> | null = null;
    let actual: ReturnType<typeof metrics> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const node = pictureBoxNode(host, element.id);
      if (!node) continue;
      const style = placePictureField(field, node, {host, element});
      drawn = metrics(node, style);
      actual = metrics(field, getComputedStyle(field));
      if (matches(drawn, actual)) {
        refresh(node);
        return;
      }
    }
    refresh(pictureBoxNode(host, element.id));
    const key = JSON.stringify([slide, name]);
    if (reported.has(key) || !window.llp) return;
    if (reported.size >= 200) reported.clear();
    reported.add(key);
    const entry = rendererErrorEntry('Large slide field geometry mismatch', {
      slide,
      box: name,
      theme,
      screen,
      overrides,
      drawn,
      field: actual ?? metrics(field, getComputedStyle(field)),
      zoom: field.style.getPropertyValue('--slide-field-scale') || null,
    });
    window.llp.log.write({...entry, level: 'warn'});
  };
}

function setStyle(
  style: CSSStyleDeclaration,
  name: string,
  value: string,
): void {
  if (style.getPropertyValue(name) !== value) style.setProperty(name, value);
}

interface PicturePoint {
  readonly x: number;
  readonly y: number;
}

/** The rendered elements that can receive text, including empty ones. */
export function markPictureBoxes(
  host: HTMLElement,
  boxes: ReadonlyMap<string, PictureBox>,
): void {
  for (const node of host.querySelectorAll<HTMLElement>(BOX_NODE)) {
    const box = boxes.get(node.dataset['themeElement'] ?? '');
    if (box === undefined) {
      if (node.hasAttribute('data-slide-edit-box')) {
        node.removeAttribute('data-slide-edit-box');
      }
      continue;
    }
    if (!node.hasAttribute('data-slide-edit-box')) {
      node.dataset['slideEditBox'] = '';
    }
    if (!node.hidden) continue;
    const {frame, style, height, rows} = box.element;
    const lineHeight = style.size * style.lineHeight;
    setStyle(node.style, '--empty-box-left', `${frame.x}px`);
    setStyle(node.style, '--empty-box-top', `${frame.y}px`);
    setStyle(node.style, '--empty-box-width', `${frame.w}px`);
    setStyle(
      node.style,
      '--empty-box-height',
      `${height ?? (rows ?? 1) * lineHeight}px`,
    );
  }
}

/** Map field offsets to glyphs, accounting for list tabs and joined rows. */
function pictureRows(node: HTMLElement, value: string) {
  const text = normalizeSlideText(value);
  const rows = [...node.children];
  const lines = text.split('\n');
  const joined =
    rows.length > 0 && rows.length < lines.length
      ? joinInnerRows(text, 1)
      : {text, gaps: [], row: -1};
  const visible = joined.text.split('\n');
  let start = 0;
  return visible.map((line, index) => {
    const row = rows[index];
    const rowStart = start;
    const gaps = index === joined.row ? joined.gaps : [];
    const tabs = /^\t*/u.exec(line)?.[0].length ?? 0;
    const hidden = row?.textContent.startsWith(line) ? 0 : tabs;
    const from = start + hidden;
    start += line.length + 1;
    for (const gap of gaps) start += gap.removed;
    const length = line.length - hidden;
    const toField = (offset: number): number => {
      let at = Math.min(length, offset) + hidden;
      for (const gap of gaps) {
        if (gap.index >= rowStart + at) break;
        at += gap.removed;
      }
      return rowStart + at;
    };
    const toGlyph = (offset: number): number => {
      let at = offset - from;
      for (const gap of gaps) {
        const used = Math.max(0, offset - gap.index - 1);
        at -= Math.min(used, gap.removed);
      }
      return Math.min(length, Math.max(0, at));
    };
    return {
      row,
      line,
      from: rowStart,
      end: start - 1,
      toField,
      toGlyph,
    };
  });
}

export interface PictureCaret {
  readonly at: number;
  readonly side: 'previous' | 'next';
}

const positions = new WeakMap<
  HTMLTextAreaElement,
  PictureCaret & {x?: number}
>();

function activeOffset(field: HTMLTextAreaElement): number {
  return field.selectionDirection === 'backward'
    ? field.selectionStart
    : field.selectionEnd;
}

export function setPictureCaret(
  field: HTMLTextAreaElement,
  caret: PictureCaret,
): void {
  positions.set(field, caret);
  field.setSelectionRange(caret.at, caret.at);
}

export function followPictureInput(field: HTMLTextAreaElement): void {
  positions.set(field, {at: activeOffset(field), side: 'previous'});
}

/** The raw text offset at a point on a row of the drawn text. */
export function caretAt(
  node: HTMLElement,
  point: PicturePoint,
  text: string,
): number {
  return pictureHit(node, point, text).at;
}

export function pictureHit(
  node: HTMLElement,
  point: PicturePoint,
  text: string,
): PictureCaret {
  const typed = normalizeSlideText(text);
  if (node.hidden) return {at: typed.length, side: 'previous'};
  const document = node.ownerDocument;
  const hit = Reflect.has(document, 'caretPositionFromPoint')
    ? document.caretPositionFromPoint(point.x, point.y)
    : null;
  const rows = [...node.children];
  const direct = hit ? rows.findIndex(row => row.contains(hit.offsetNode)) : -1;
  const index =
    direct >= 0
      ? direct
      : rows.findIndex(row => {
          const bounds = row.getBoundingClientRect();
          return point.y >= bounds.top && point.y < bounds.bottom;
        });
  const row = rows[index];
  if (row === undefined) return {at: typed.length, side: 'previous'};
  const range = document.createRange();
  range.selectNodeContents(row);
  const body = row.firstChild;
  if (body instanceof Text && body.length && glyphRect(body, 0)) {
    const offset =
      hit?.offsetNode === body ? hit.offset : glyphOffset(body, point);
    const previous = glyphRect(body, offset - 1);
    const next = glyphRect(body, offset);
    const side =
      previous && (!next || point.y < (previous.bottom + next.top) / 2)
        ? 'previous'
        : 'next';
    return {
      at: pictureRows(node, typed)[index]?.toField(offset) ?? typed.length,
      side,
    };
  }
  if (hit && direct >= 0) range.setEnd(hit.offsetNode, hit.offset);
  return {
    at:
      pictureRows(node, typed)[index]?.toField(range.toString().length) ??
      typed.length,
    side: 'next',
  };
}

function glyphRect(body: Text, at: number): DOMRect | undefined {
  if (at < 0 || at >= body.length) return undefined;
  const range = body.ownerDocument.createRange();
  if (typeof range.getClientRects !== 'function') return undefined;
  range.setStart(body, at);
  range.setEnd(body, at + 1);
  return [...range.getClientRects()].at(0);
}

/** Resolve a hit on the row itself, including the space beyond its last glyph. */
function glyphOffset(body: Text, point: PicturePoint): number {
  let low = 0;
  let high = body.length;
  while (low < high) {
    const at = Math.floor((low + high) / 2);
    const glyph = glyphRect(body, at);
    if (!glyph) return body.length;
    if (
      point.y >= glyph.bottom ||
      (point.y >= glyph.top && point.x >= glyph.left + glyph.width / 2)
    ) {
      low = at + 1;
    } else high = at;
  }
  return low;
}

/** The caret at a point on the drawn text, looked up through the field. */
function caretUnder(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  point: PicturePoint,
): PictureCaret {
  const pointerEvents = field.style.pointerEvents;
  field.style.pointerEvents = 'none';
  try {
    return pictureHit(node, point, field.value);
  } finally {
    field.style.pointerEvents = pointerEvents;
  }
}

/** Places the editing caret at a point on the text under the field. */
export function movePictureCaret(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  point: PicturePoint & {readonly count?: number; readonly extend?: boolean},
): void {
  const caret = caretUnder(field, node, point);
  const {at} = caret;
  const {value} = field;
  if (point.extend) {
    extendPictureSelection(field, caret);
  } else if (point.count === 2) {
    positions.delete(field);
    const word = new Intl.Segmenter(undefined, {granularity: 'word'})
      .segment(value)
      .containing(at);
    if (word) {
      field.setSelectionRange(word.index, word.index + word.segment.length);
    }
  } else if (point.count === 3) {
    positions.delete(field);
    const next = value.indexOf('\n', at);
    field.setSelectionRange(
      value.lastIndexOf('\n', at - 1) + 1,
      next < 0 ? value.length : next,
    );
  } else setPictureCaret(field, caret);
}

/**
 * Selects the text from `anchor` to the point, for a drag that began on the
 * drawn text before the field was there to take it.
 */
export function selectPictureText(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  {anchor, point}: {readonly anchor: number; readonly point: PicturePoint},
): void {
  extendPictureSelection(field, caretUnder(field, node, point), anchor);
}

function extendPictureSelection(
  field: HTMLTextAreaElement,
  caret: PictureCaret,
  anchor = field.selectionDirection === 'backward'
    ? field.selectionEnd
    : field.selectionStart,
): void {
  const {at} = caret;
  positions.set(field, caret);
  field.setSelectionRange(
    Math.min(anchor, at),
    Math.max(anchor, at),
    at < anchor ? 'backward' : 'forward',
  );
}

const TEXT_STYLES = [
  'tab-size',
  'font-family',
  'font-weight',
  'font-size',
  'line-height',
  'letter-spacing',
  'text-indent',
  'text-align',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'color',
] as const;

function emptyTextStyle(element: ThemeTextElement): CSSStyleDeclaration {
  const sample = document.createElement('div');
  writeRows(sample, {
    text: '',
    style: element.style,
    width: element.frame.w,
    wrap: element.wrap ?? 'normal',
    continued: false,
  });
  sample.style.fontSize = `${element.style.size}px`;
  return sample.style;
}

/** Positions a field over the text in the coordinate system of the picture. */
export function placePictureField(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  {host, element}: {host: HTMLElement; element: ThemeTextElement},
): CSSStyleDeclaration {
  const rect = node.getBoundingClientRect();
  const root = host.getBoundingClientRect();
  const scale =
    (node.parentElement?.getBoundingClientRect().width ?? 0) /
      THEME_CANVAS.width || 1;
  const computed = node.hidden
    ? emptyTextStyle(element)
    : getComputedStyle(node);
  const {style} = field;
  const paragraph = [...node.children].find(
    row => row.textContent.trim() !== '',
  );
  const indent =
    node.hidden || paragraph === undefined
      ? computed.getPropertyValue('--bullet-indent')
      : getComputedStyle(paragraph).paddingLeft;
  for (const property of TEXT_STYLES) {
    const value =
      property === 'padding-left' && indent !== '' && indent !== '0px'
        ? `calc(${computed.paddingLeft || '0px'} + ${indent})`
        : computed.getPropertyValue(property);
    setStyle(style, property, value);
  }
  setStyle(style, 'left', `${rect.left - root.left}px`);
  setStyle(style, 'top', `${rect.top - root.top}px`);
  setStyle(style, 'width', `${rect.width / scale || element.frame.w}px`);
  setStyle(style, 'transform', `scale(${scale})`);
  setStyle(style, '--slide-field-scale', String(scale));
  setStyle(
    style,
    'white-space',
    node.dataset['keepRows'] === 'true' ? 'pre' : 'pre-wrap',
  );
  setStyle(
    style,
    'text-wrap-style',
    node.dataset['wrap'] === 'balance' ? 'balance' : '',
  );
  setStyle(style, 'height', `${rect.height / scale}px`);
  return computed;
}

/** Use measured row heights for wrapped paragraphs and the field's line
 * height when the picture is empty. */
export function placeEmptyBullet(
  marker: HTMLElement,
  field: HTMLTextAreaElement,
  {node, element}: {node: HTMLElement; element: ThemeTextElement},
): void {
  if (
    element.style.bullets !== true ||
    field.selectionStart !== field.selectionEnd
  ) {
    if (!marker.hidden) marker.hidden = true;
    return;
  }
  const lines = field.value.split('\n');
  const index =
    field.value.slice(0, field.selectionStart).split('\n').length - 1;
  const paragraph = paragraphStyle(element.style, lines[index] ?? '');
  if (paragraph.text !== '' || paragraph.bullet === 'none') {
    if (!marker.hidden) marker.hidden = true;
    return;
  }
  const rows = node.hidden ? [] : [...node.children];
  const lineHeight =
    parseFloat(field.style.fontSize) * element.style.lineHeight;
  let offset = 0;
  for (let i = 0; i < index; i++) {
    offset +=
      rows[i]?.getBoundingClientRect().height ??
      lineHeight *
        paragraphStyle(element.style, lines[i] ?? '').scale *
        Number(field.style.getPropertyValue('--slide-field-scale'));
  }
  const computed = node.hidden
    ? emptyTextStyle(element)
    : getComputedStyle(node);
  const {style} = marker;
  for (const property of [
    '--bullet-left',
    '--bullet-top',
    '--bullet-size',
    '--bullet-pixel',
  ]) {
    setStyle(style, property, computed.getPropertyValue(property));
  }
  setStyle(style, 'color', field.style.color);
  marker.dataset['bulletShape'] = paragraph.bullet;
  setStyle(
    style,
    'font-size',
    paragraph.level === 0
      ? field.style.fontSize
      : `${parseFloat(field.style.fontSize) * paragraph.scale}px`,
  );
  const scale = Number(field.style.getPropertyValue('--slide-field-scale'));
  setStyle(
    style,
    'left',
    paragraph.indent === 0
      ? field.style.left
      : `${parseFloat(field.style.left) + paragraph.indent * scale}px`,
  );
  setStyle(style, 'top', `${parseFloat(field.style.top) + offset}px`);
  setStyle(style, 'transform', field.style.transform);
  if (marker.hidden) marker.hidden = false;
}

function emptyLineLeft(
  bounds: DOMRect,
  field: HTMLTextAreaElement,
  {
    style,
    row,
    scale = 1,
  }: {
    style: ThemeTextElement['style'];
    row?: Element;
    scale?: number;
  },
): number {
  const factor =
    Number(field.style.getPropertyValue('--slide-field-scale')) || 1;
  const computed = getComputedStyle(row ?? field);
  const padding = parseFloat(computed.paddingLeft) || 0;
  const bullet = style.bullets
    ? (parseFloat(field.style.fontSize) * scale * 107) / 86
    : 0;
  const indent = parseFloat(computed.textIndent || field.style.textIndent) || 0;
  const left = bounds.left + (Math.max(padding, bullet) + indent) * factor;
  const right =
    bounds.right - (parseFloat(computed.paddingRight) || 0) * factor;
  if (style.align === 'right') return right;
  if (style.align === 'center') return (left + right) / 2;
  return left;
}

/** Use the adjacent glyph on the chosen side, including at a soft wrap. */
function caretRect(
  body: Text,
  offset: number,
  {
    side,
    collapsed,
  }: {side: PictureCaret['side']; collapsed?: DOMRect | undefined},
): DOMRect | undefined {
  const previous = glyphRect(body, offset - 1);
  const next = glyphRect(body, offset);
  if (collapsed && (!previous || !next || previous.top === next.top)) {
    return collapsed;
  }
  if (previous && (side === 'previous' || !next)) {
    return new DOMRect(previous.right, previous.top, 0, previous.height);
  }
  return next && new DOMRect(next.left, next.top, 0, next.height);
}

/** Follow visual rows while leaving movement beyond the picture to the field. */
export function movePictureKey(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  {key, shiftKey}: Pick<KeyboardEvent, 'key' | 'shiftKey'>,
): boolean {
  const at = activeOffset(field);
  const saved = positions.get(field);
  const current = saved?.at === at ? saved : undefined;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    // NOTE(0913vision): The native field moves by grapheme. Use the edge of the glyph crossed.
    positions.set(field, {
      at,
      side: key === 'ArrowRight' ? 'previous' : 'next',
    });
    return false;
  }
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  if (!vertical && key !== 'Home' && key !== 'End') return false;
  const rows = pictureRows(node, field.value);
  const index = rows.findIndex(row => at >= row.from && at <= row.end);
  const mapped = rows[index];
  const body = mapped?.row?.firstChild;
  if (!mapped || !(body instanceof Text) || node.hidden) return false;
  const rect = caretRect(body, mapped.toGlyph(at), {
    side: saved?.side ?? 'next',
  });
  if (!rect) return false;
  const y = rect.top + rect.height / 2;
  const start = glyphOffset(body, {x: -Infinity, y});
  const end = glyphOffset(body, {x: Infinity, y});
  let target: PictureCaret;
  if (vertical) {
    const up = key === 'ArrowUp';
    const adjacent = glyphRect(body, up ? start - 1 : end);
    if (!adjacent) return false;
    const x = current?.x ?? rect.left;
    const offset = glyphOffset(body, {
      x,
      y: adjacent.top + adjacent.height / 2,
    });
    const last = glyphOffset(body, {
      x: Infinity,
      y: adjacent.top + adjacent.height / 2,
    });
    target = {
      at: mapped.toField(offset),
      side: offset === last ? 'previous' : 'next',
    };
  } else {
    target =
      key === 'Home'
        ? {at: mapped.toField(start), side: 'next'}
        : {at: mapped.toField(end), side: 'previous'};
  }
  if (shiftKey) extendPictureSelection(field, target);
  else setPictureCaret(field, target);
  if (vertical) positions.set(field, {...target, x: current?.x ?? rect.left});
  return true;
}

/** Paint the browser's selection on the picture's glyphs. */
export function placePictureSelection(
  layer: HTMLElement,
  field: HTMLTextAreaElement,
  {node, element}: {node: HTMLElement; element: ThemeTextElement},
): void {
  layer.replaceChildren();
  const root = layer.getBoundingClientRect();
  const draw = (rect: DOMRect, caret: boolean): void => {
    drawMark({layer, field, root}, rect, caret);
  };
  const {selectionStart: start, selectionEnd: end} = field;
  for (const [index, mapped] of pictureRows(node, field.value).entries()) {
    const {row, line, from, end: through, toGlyph} = mapped;
    if (end < from || start > through) continue;
    const body = row?.firstChild;
    if (!row || !(body instanceof Text) || node.hidden) {
      if (start === end) {
        const frame = field.getBoundingClientRect();
        const factor =
          Number(field.style.getPropertyValue('--slide-field-scale')) || 1;
        const height =
          parseFloat(field.style.fontSize) * element.style.lineHeight * factor;
        const left = emptyLineLeft(frame, field, {style: element.style});
        draw(new DOMRect(left, frame.top + index * height, 0, height), true);
      }
      continue;
    }
    const {text, scale} = paragraphStyle(element.style, line);
    const offset = (at: number): number => Math.min(body.length, toGlyph(at));
    const range = document.createRange();
    range.setStart(body, offset(start));
    range.setEnd(body, offset(end));
    const rects =
      typeof range.getClientRects === 'function'
        ? [...range.getClientRects()]
        : [];
    if (start === end && text !== '') {
      const rect = caretRect(body, offset(start), {
        side: positions.get(field)?.side ?? 'next',
        collapsed: rects.at(-1),
      });
      if (rect) rects.splice(0, rects.length, rect);
    }
    if (start === end && (text === '' || rects.length === 0)) {
      const rect = row.getBoundingClientRect();
      const left = emptyLineLeft(rect, field, {
        style: element.style,
        row,
        scale,
      });
      rects.push(new DOMRect(left, rect.top, 0, rect.height));
    }
    if (start === end) {
      const rect = rects.at(-1);
      if (rect) {
        const line = row.getBoundingClientRect();
        const height =
          parseFloat(field.style.fontSize) *
          scale *
          element.style.lineHeight *
          Number(field.style.getPropertyValue('--slide-field-scale'));
        const top =
          line.height > 0
            ? line.top + Math.round((rect.top - line.top) / height) * height
            : rect.top;
        draw(new DOMRect(rect.left, top, 0, height || rect.height), true);
      }
    } else {
      for (const rect of rects) draw(rect, false);
    }
  }
}

function drawMark(
  {
    layer,
    field,
    root,
  }: {layer: HTMLElement; field: HTMLTextAreaElement; root: DOMRect},
  rect: DOMRect,
  caret: boolean,
): void {
  const mark = document.createElement('span');
  const pixel = window.devicePixelRatio || 1;
  const left = caret ? Math.round(rect.left * pixel) / pixel : rect.left;
  if (caret) mark.dataset['pictureCaret'] = '';
  Object.assign(mark.style, {
    left: `${left - root.left}px`,
    top: `${rect.top - root.top}px`,
    width: caret ? '1.5px' : `${Math.max(1, rect.width)}px`,
    height: `${rect.height}px`,
    background: caret
      ? `var(--picture-caret, ${field.style.color})`
      : 'color-mix(in srgb, var(--picture-selection, var(--accent)) 40%, transparent)',
  });
  layer.append(mark);
}

/** The drawn node for an edit, which can be replaced when the picture redraws. */
export function pictureBoxNode(
  host: HTMLElement,
  id: string,
): HTMLElement | undefined {
  return [...host.querySelectorAll<HTMLElement>(BOX_NODE)].find(
    node => node.dataset['themeElement'] === id,
  );
}
