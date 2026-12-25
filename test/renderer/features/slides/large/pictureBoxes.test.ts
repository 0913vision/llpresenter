import {afterEach, expect, it, onTestFinished, vi} from 'vitest';
import {
  caretAt,
  movePictureCaret,
  placeEmptyBullet,
  placePictureField,
} from '@renderer/features/slides/large/pictureBoxes';
import {bulletClass, writeRows} from '@renderer/rendering/theme/textRows';
import {BUILT_IN_THEME_IDS} from '@core/theme';
import {builtIn} from '@fixtures/core/themeOutput';

const point = {x: 30, y: 20};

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
