import type {ThemeTextElement} from '@core/schema/screens/theme';
import {THEME_CANVAS} from '@core/schema/screens/screens';
import {writeRows} from '@renderer/rendering/theme/textRows';

/** A drawn element that represents one editable slide text. */
export interface PictureBox {
  readonly element: ThemeTextElement;
  readonly name: string;
}

const BOX_NODE = '[data-theme-element][data-kind="text"]';

/** Observe the drawing alone. The editor's field and overlays are siblings. */
export function observePicture(
  host: HTMLElement,
  update: () => void,
): MutationObserver {
  const observer = new MutationObserver(update);
  const picture = host.querySelector('[data-theme-view]');
  if (picture !== null) {
    observer.observe(picture, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
  }
  return observer;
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

/** The raw text offset at a point on a row of the drawn text. */
export function caretAt(
  node: HTMLElement,
  point: PicturePoint,
  text: string,
): number {
  const typed = text.replace(/\r\n?/gu, '\n');
  if (node.hidden) return typed.length;
  const document = node.ownerDocument;
  const hit = Reflect.has(document, 'caretPositionFromPoint')
    ? document.caretPositionFromPoint(point.x, point.y)
    : null;
  if (hit === null) return typed.length;
  const rows = [...node.children];
  const index = rows.findIndex(row => row.contains(hit.offsetNode));
  const row = rows[index];
  if (row === undefined) return typed.length;
  const range = document.createRange();
  range.selectNodeContents(row);
  range.setEnd(hit.offsetNode, hit.offset);
  const trimmed = typed.trim();
  const before = typed.length - typed.trimStart().length;
  const lines = trimmed.split('\n');
  const offset = range.toString().length;
  if (lines.length !== rows.length) {
    let unjoined = offset;
    for (const gap of trimmed.matchAll(/\s*\n\s*/gu)) {
      if (gap.index >= unjoined) break;
      unjoined += gap[0].length - 1;
    }
    return before + Math.min(unjoined, trimmed.length);
  }
  const preceding = lines
    .slice(0, index)
    .reduce((sum, line) => sum + line.length + 1, 0);
  return before + preceding + Math.min(offset, lines[index]?.length ?? 0);
}

/** The caret at a point on the drawn text, looked up through the field. */
function caretUnder(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  point: PicturePoint,
): number {
  const pointerEvents = field.style.pointerEvents;
  field.style.pointerEvents = 'none';
  try {
    return caretAt(node, point, field.value);
  } finally {
    field.style.pointerEvents = pointerEvents;
  }
}

/** Places the editing caret at a point on the text under the field. */
export function movePictureCaret(
  field: HTMLTextAreaElement,
  node: HTMLElement,
  point: PicturePoint,
): void {
  const at = caretUnder(field, node, point);
  field.setSelectionRange(at, at);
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
  const at = caretUnder(field, node, point);
  field.setSelectionRange(
    Math.min(anchor, at),
    Math.max(anchor, at),
    at < anchor ? 'backward' : 'forward',
  );
}

const TEXT_STYLES = [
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
): void {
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
  if (field.scrollHeight > field.clientHeight) {
    style.height = `${field.scrollHeight}px`;
  }
}

/** The picture trims outer blank lines. Use its measured heights for wrapped
 * paragraphs and the field's line height for rows outside the picture. */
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
  if (lines[index] !== '') {
    if (!marker.hidden) marker.hidden = true;
    return;
  }
  const first = lines.findIndex(line => line.trim() !== '');
  const rows = node.hidden ? [] : [...node.children];
  const lineHeight =
    parseFloat(field.style.fontSize) * element.style.lineHeight;
  let offset = 0;
  for (let i = 0; i < index; i++) {
    offset +=
      rows[i - first]?.getBoundingClientRect().height ??
      lineHeight * Number(field.style.getPropertyValue('--slide-field-scale'));
  }
  const computed = node.hidden
    ? emptyTextStyle(element)
    : getComputedStyle(node);
  const {style} = marker;
  for (const property of ['--bullet-left', '--bullet-top', '--bullet-size']) {
    setStyle(style, property, computed.getPropertyValue(property));
  }
  setStyle(style, 'color', field.style.color);
  setStyle(style, 'font-size', field.style.fontSize);
  setStyle(style, 'left', field.style.left);
  setStyle(style, 'top', `${parseFloat(field.style.top) + offset}px`);
  setStyle(style, 'transform', field.style.transform);
  if (marker.hidden) marker.hidden = false;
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
