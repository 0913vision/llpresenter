import {afterEach, expect, it, onTestFinished, vi} from 'vitest';
import {
  caretAt,
  movePictureCaret,
  placePictureField,
} from '@renderer/features/slides/large/pictureBoxes';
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
  box.innerHTML = '<div>첫 줄</div><div>둘째 줄</div>';
  mockHitTest(() => ({
    offsetNode: box.children[1]?.firstChild,
    offset: 2,
  }));

  expect(caretAt(box, point, '  첫 줄\r\n둘째 줄  ')).toBe(8);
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
