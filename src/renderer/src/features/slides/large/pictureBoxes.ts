import type {ThemeTextElement} from '@core/schema/screens/theme';
import {THEME_CANVAS} from '@core/schema/screens/screens';
import {writeRows} from '@renderer/rendering/theme/textRows';

/** A drawn element that represents one editable slide text. */
export interface PictureBox {
  readonly element: ThemeTextElement;
  readonly name: string;
}

const BOX_NODE = '[data-theme-element][data-kind="text"]';

/** The rendered elements that can receive text, including empty ones. */
export function markPictureBoxes(
  host: HTMLElement,
  boxes: ReadonlyMap<string, PictureBox>,
): void {
  for (const node of host.querySelectorAll<HTMLElement>(BOX_NODE)) {
    const box = boxes.get(node.dataset['themeElement'] ?? '');
    if (box === undefined) {
      node.removeAttribute('data-slide-edit-box');
      continue;
    }
    node.dataset['slideEditBox'] = '';
    if (!node.hidden) continue;
    const {frame, style, height, rows} = box.element;
    const lineHeight = style.size * style.lineHeight;
    node.style.setProperty('--empty-box-left', `${frame.x}px`);
    node.style.setProperty('--empty-box-top', `${frame.y}px`);
    node.style.setProperty('--empty-box-width', `${frame.w}px`);
    node.style.setProperty(
      '--empty-box-height',
      `${height ?? (rows ?? 1) * lineHeight}px`,
    );
  }
}

/** The raw text offset at a point on a row of the drawn text. */
export function caretAt(
  node: HTMLElement,
  point: {readonly x: number; readonly y: number},
  text: string,
): number {
  const hit = Reflect.has(document, 'caretPositionFromPoint')
    ? document.caretPositionFromPoint(point.x, point.y)
    : null;
  const typed = text.replace(/\r\n?/gu, '\n');
  if (hit === null || node.hidden) return typed.length;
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
  for (const property of TEXT_STYLES) {
    field.style.setProperty(property, computed.getPropertyValue(property));
  }
  const {style} = field;
  style.left = `${rect.left - root.left}px`;
  style.top = `${rect.top - root.top}px`;
  style.width = `${rect.width / scale || element.frame.w}px`;
  style.transform = `scale(${scale})`;
  style.setProperty('--slide-field-scale', String(scale));
  style.whiteSpace = node.dataset['keepRows'] === 'true' ? 'pre' : 'pre-wrap';
  style.textWrapStyle = node.dataset['wrap'] === 'balance' ? 'balance' : '';
  style.height = `${rect.height / scale}px`;
  if (field.scrollHeight > field.clientHeight) {
    style.height = `${field.scrollHeight}px`;
  }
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
