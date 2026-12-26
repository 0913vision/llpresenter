import {afterEach, expect, it, onTestFinished, vi} from 'vitest';
import {
  caretAt,
  movePictureCaret,
  movePictureKey,
  followPictureInput,
  selectPictureText,
  placeEmptyBullet,
  placePictureField,
  placePictureSelection,
} from '@renderer/features/slides/large/pictureBoxes';
import {bulletClass, writeRows} from '@renderer/rendering/theme/textRows';
import {BUILT_IN_THEME_IDS} from '@core/theme';
import {builtIn} from '@fixtures/core/themeOutput';

const point = {x: 30, y: 20};

it.each([
  ['left', 0, 10],
  ['center', 0, 110],
  ['right', 0, 210],
  ['left', 20, 20],
  ['center', 20, 113],
  ['right', 20, 206],
] as const)(
  'aligns empty lines to the %s with %i px left padding',
  (align, padding, expected) => {
    const screen = builtIn(BUILT_IN_THEME_IDS.notice).screens.audience;
    if (screen.mode !== 'own') throw new Error('Missing audience layout');
    const text = screen.elements.find(value => value.kind === 'text');
    if (text?.kind !== 'text') throw new Error('Missing text');
    const element = {
      ...text,
      style: {...text.style, align, bullets: false, lineHeight: 1},
    };
    const layer = document.createElement('div');
    const field = document.createElement('textarea');
    const node = document.createElement('div');
    field.style.fontSize = '40px';
    field.style.setProperty('--slide-field-scale', '0.5');
    field.style.paddingLeft = `${padding}px`;
    field.style.paddingRight = padding ? '8px' : '0px';
    field.getBoundingClientRect = () => new DOMRect(10, 30, 200, 60);
    for (const value of ['', 'A\n\nB', 'A\n']) {
      field.value = value;
      const at = value ? 2 : 0;
      field.setSelectionRange(at, at);
      node.replaceChildren(
        ...value.split('\n').map((line, index) => {
          const row = document.createElement('div');
          row.textContent = line || '\u00a0';
          row.style.paddingLeft = field.style.paddingLeft;
          row.style.paddingRight = field.style.paddingRight;
          row.getBoundingClientRect = () =>
            new DOMRect(10, 30 + index * 20, 200, 20);
          return row;
        }),
      );
      for (const hidden of [false, true]) {
        node.hidden = hidden;
        placePictureSelection(layer, field, {node, element});
        const caret = layer.querySelector<HTMLElement>('[data-picture-caret]');
        expect(caret?.style.left).toBe(`${expected}px`);
        expect(caret?.style.top).toBe(value ? '50px' : '30px');
        expect(caret?.style.height).toBe('20px');
      }
    }
  },
);

afterEach(() => {
  Reflect.deleteProperty(document, 'caretPositionFromPoint');
});

function mockHitTest(hitTest: () => unknown): void {
  Object.defineProperty(document, 'caretPositionFromPoint', {
    configurable: true,
    value: hitTest,
  });
}

it('maps a hit on the second rendered row to a normalized text offset', () => {
  const box = document.createElement('div');
  box.innerHTML = '<div>  첫 줄</div><div>둘째 줄  </div>';
  mockHitTest(() => ({
    offsetNode: box.children[1]?.firstChild,
    offset: 2,
  }));

  expect(caretAt(box, point, '  첫 줄\r\n둘째 줄  ')).toBe(8);
});

it('maps clicks through joined lines between outer blank rows', () => {
  const box = document.createElement('div');
  box.innerHTML = '<div>&nbsp;</div><div>  A B C  </div><div>&nbsp;</div>';
  const text = '\n  A\n  B\nC  \n';
  mockHitTest(() => ({offsetNode: box.children[1]?.firstChild, offset: 6}));
  expect(caretAt(box, point, text)).toBe(text.indexOf('C'));
  mockHitTest(() => ({offsetNode: box.children[2]?.firstChild, offset: 1}));
  expect(caretAt(box, point, text)).toBe(text.length);
});

it('uses the end of the text when the point hits a different box', () => {
  const box = document.createElement('div');
  mockHitTest(() => ({
    offsetNode: document.createTextNode('Other'),
    offset: 0,
  }));

  expect(caretAt(box, point, 'First\r\nSecond')).toBe(12);
});

it('collapses the selection at the position hit through the editing field', () => {
  const box = document.createElement('div');
  box.innerHTML = '<div>Text</div>';
  const field = document.createElement('textarea');
  field.value = 'Text';
  field.setSelectionRange(0, 4);
  const hitTest = vi.fn(() => {
    expect(field.style.pointerEvents).toBe('none');
    return {offsetNode: box.firstChild?.firstChild, offset: 2};
  });
  mockHitTest(hitTest);

  movePictureCaret(field, box, point);

  expect(hitTest).toHaveBeenCalledWith(point.x, point.y);
  expect([field.selectionStart, field.selectionEnd]).toEqual([2, 2]);
  expect(field.style.pointerEvents).toBe('');
});

it('copies paragraph padding and clears it when the rendered rows have no indent', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.notice);
  const screen = theme.screens.audience;
  if (screen.mode !== 'own') throw new Error('Missing audience layout');
  const element = screen.elements.find(
    value => value.kind === 'text' && value.style.bullets === true,
  );
  if (element?.kind !== 'text') throw new Error('Missing bullet text');
  const host = document.createElement('div');
  const box = document.createElement('div');
  const row = document.createElement('div');
  const field = document.createElement('textarea');
  row.textContent = 'First paragraph';
  box.style.paddingLeft = '0px';
  row.style.paddingLeft = '107px';
  box.append(row);
  host.append(box, field);
  document.body.append(host);
  onTestFinished(() => host.remove());

  placePictureField(field, box, {host, element});
  expect(field.style.paddingLeft).toMatch(/107px/u);

  row.style.paddingLeft = '0px';
  placePictureField(field, box, {host, element});
  expect(getComputedStyle(field).paddingLeft).toBe('0px');
});

it('shows a bullet only on the empty paragraph at the caret in a bulleted box', () => {
  const screen = builtIn(BUILT_IN_THEME_IDS.notice).screens.audience;
  if (screen.mode !== 'own') throw new Error('Missing audience layout');
  const element = screen.elements.find(
    value => value.kind === 'text' && value.style.bullets === true,
  );
  if (element?.kind !== 'text') throw new Error('Missing bullet text');
  const host = document.createElement('div');
  const box = document.createElement('div');
  const field = document.createElement('textarea');
  const marker = document.createElement('div');
  host.append(box, field, marker);
  document.body.append(host);
  onTestFinished(() => host.remove());
  const draw = (text: string): void => {
    writeRows(box, {
      text,
      style: element.style,
      width: element.frame.w,
      continued: false,
      wrap: 'normal',
    });
    box.style.fontSize = '86px';
    box.style.paddingLeft = '0px';
    placePictureField(field, box, {host, element});
    placeEmptyBullet(marker, field, {node: box, element});
  };
  field.value = 'First\n';
  draw(field.value);
  expect(marker.hidden).toBe(false);
  expect(marker.style.fontSize).toBe(box.style.fontSize);
  expect(marker.style.getPropertyValue('--bullet-size')).toBe(
    box.style.getPropertyValue('--bullet-size'),
  );
  field.value = 'First\n\t';
  draw(field.value);
  expect(marker.hidden).toBe(false);
  expect(marker.dataset['bulletShape']).toBe('circle');
  expect(marker.style.fontSize).toBe('86px');
  expect(marker.style.getPropertyValue('--bullet-pixel')).toBe(
    box.style.getPropertyValue('--bullet-pixel'),
  );
  field.value = 'First\nA';
  draw(field.value);
  expect(marker.hidden).toBe(true);
  expect(box.lastElementChild?.className).toBe(bulletClass);
  field.value = 'First\n';
  field.setSelectionRange(2, 2);
  draw(field.value);
  expect(marker.hidden).toBe(true);
  field.setSelectionRange(6, 6);
  placeEmptyBullet(marker, field, {
    node: box,
    element: {...element, style: {...element.style, bullets: false}},
  });
  expect(marker.hidden).toBe(true);
});

it('counts invisible tabs when a hit lands on a nested paragraph', () => {
  const box = document.createElement('div');
  box.innerHTML = '<div>First</div><div>Next</div>';
  mockHitTest(() => ({offsetNode: box.children[1]?.firstChild, offset: 2}));
  expect(caretAt(box, point, '\tFirst\n\t\tNext')).toBe(11);
});

function mockWrappedText() {
  const screen = builtIn(BUILT_IN_THEME_IDS.notice).screens.audience;
  if (screen.mode !== 'own') throw new Error('Missing audience layout');
  const text = screen.elements.find(value => value.kind === 'text');
  if (text?.kind !== 'text') throw new Error('Missing text');
  const element = {
    ...text,
    style: {...text.style, bullets: false, lineHeight: 1},
  };
  const field = document.createElement('textarea');
  const node = document.createElement('div');
  const layer = document.createElement('div');
  field.style.fontSize = '20px';
  field.style.setProperty('--slide-field-scale', '1');
  field.value = 'abcdef';
  node.innerHTML = '<div>abcdef</div>';
  const row = node.firstElementChild;
  if (!row) throw new Error('Missing row');
  row.getBoundingClientRect = () => new DOMRect(0, 0, 100, 60);
  const prototype = Range.prototype;
  Object.defineProperty(prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      const rects = [];
      for (let i = this.startOffset; i < this.endOffset; i++) {
        const line = Math.floor(i / 2);
        rects.push(new DOMRect(20 + (i % 2) * 10, line * 20, 10, 20));
      }
      return rects;
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(prototype, 'getClientRects');
  });
  const paint = () => {
    placePictureSelection(layer, field, {node, element});
    const mark = layer.querySelector<HTMLElement>('[data-picture-caret]');
    return [field.selectionEnd, mark?.style.left, mark?.style.top];
  };
  return {field, node, layer, paint};
}

it('paints both sides of the same wrap offset and moves to the current row edges', () => {
  const {field, node, paint} = mockWrappedText();
  movePictureCaret(field, node, {x: 90, y: 10});
  expect(paint()).toEqual([2, '40px', '0px']);
  movePictureKey(field, node, {key: 'Home', shiftKey: false});
  expect(paint()).toEqual([0, '20px', '0px']);
  movePictureKey(field, node, {key: 'End', shiftKey: false});
  expect(paint()).toEqual([2, '40px', '0px']);
  movePictureCaret(field, node, {x: 0, y: 30});
  expect(paint()).toEqual([2, '20px', '20px']);
  movePictureKey(field, node, {key: 'End', shiftKey: false});
  expect(paint()).toEqual([4, '40px', '20px']);
});

it('keeps the end column across three rows and extends to the same edge', () => {
  const {field, node, paint, layer} = mockWrappedText();
  field.setSelectionRange(6, 6);
  movePictureKey(field, node, {key: 'ArrowUp', shiftKey: false});
  expect(paint()).toEqual([4, '40px', '20px']);
  movePictureKey(field, node, {key: 'ArrowUp', shiftKey: false});
  expect(paint()).toEqual([2, '40px', '0px']);
  movePictureKey(field, node, {key: 'ArrowDown', shiftKey: true});
  expect([field.selectionStart, field.selectionEnd]).toEqual([2, 4]);
  paint();
  expect(layer.children).toHaveLength(2);
  selectPictureText(field, node, {anchor: 0, point: {x: 90, y: 10}});
  expect(field.selectionEnd).toBe(2);
});

it('follows the inserted glyph at a wrap and respects hard breaks', () => {
  const {field, node, paint} = mockWrappedText();
  field.value = 'acdef';
  field.setSelectionRange(1, 1);
  field.setRangeText('b', 1, 1, 'end');
  followPictureInput(field);
  expect(paint()).toEqual([2, '40px', '0px']);
  field.value = 'ab\ncd';
  node.innerHTML = '<div>ab</div><div>cd</div>';
  field.setSelectionRange(1, 1);
  movePictureKey(field, node, {key: 'End', shiftKey: false});
  expect(field.selectionEnd).toBe(2);
  field.setSelectionRange(4, 4);
  movePictureKey(field, node, {key: 'Home', shiftKey: false});
  expect(field.selectionEnd).toBe(3);
});
