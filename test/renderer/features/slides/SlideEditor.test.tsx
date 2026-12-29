import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {lendPreviewImage} from '@renderer/rendering/media/previewMedia';
import {bulletClass} from '@renderer/rendering/theme/textRows';
import {act, fireEvent, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {BUILT_IN_THEME_IDS, SONG_THEME_IDS} from '@core/theme/builtIn/ids';
import {elementFrameKey} from '@core/slides';
import {builtIn} from '@fixtures/core/themeOutput';
import {mediaTransfer} from '@fixtures/renderer/features/media/mediaTesting';
import {
  MEDIA_DRAG_MIME,
  writeMediaDrag,
  writeVisualDrag,
} from '@renderer/features/media/mediaDrag';
import {seedCanvasGrid} from '@renderer/platform/canvasGrid';
import {useThemes} from '@renderer/platform/documents/themes';
import {useMedia} from '@renderer/platform/documents/media';
import {fixtureMedia, itemMedia} from '@fixtures/core/mediaList';
import {lyricsSlide, slideId, slideOf, verseOf} from '@fixtures/core/slides';
import {renderEditor, textsOf} from '@fixtures/renderer/features/slides/editor';

let clipboard = '';

beforeEach(() => {
  clipboard = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        clipboard = text;
        return Promise.resolve();
      },
      readText: () => Promise.resolve(clipboard),
    },
  });
});

function song() {
  return [
    slideOf(1, 'songTitle', {texts: {제목: '새 노래'}}),
    lyricsSlide(2, '새 아침을 노래해요\n함께 걸어요'),
    lyricsSlide(3, '빛을 따라가요'),
  ];
}

function surface(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-slide-surface]');
  if (found === null) throw new Error('Missing slides');
  return found;
}

function row(index: number): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-song-slide][data-slide-index="${index}"]`,
  );
  if (found === null) throw new Error(`Missing slide ${index}`);
  return found;
}

function field(index: number, name: string): HTMLTextAreaElement {
  const found = within(row(index)).getByRole('textbox', {name});
  if (!(found instanceof HTMLTextAreaElement)) throw new Error('Not a field');
  return found;
}

function inspector() {
  return within(screen.getByRole('region', {name: '슬라이드 속성'}));
}

async function openTab(name: string): Promise<void> {
  await userEvent.click(inspector().getByRole('tab', {name}));
}

function selected() {
  return [
    ...document.querySelectorAll('[data-song-slide][aria-selected="true"]'),
  ].map(node => Number(node.getAttribute('data-slide-index')));
}

function caretAt(input: HTMLTextAreaElement, at: number): void {
  act(() => {
    input.focus();
    input.setSelectionRange(at, at);
  });
}

function key(name: string, more: object = {}): void {
  fireEvent.keyDown(surface(), {key: name, ...more});
}

it.each([true, false])(
  'returns to the chosen slide after changing the view from grid=%s',
  async grid => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    try {
      renderEditor(song(), {grid});
      const user = userEvent.setup();
      await user.click(row(1));
      await user.click(
        screen.getByRole('button', {name: grid ? '목록 보기' : '격자 보기'}),
      );
      expect(document.activeElement).toBe(row(1));
      expect(row(1).hasAttribute('data-grid')).toBe(!grid);
      await user.keyboard('{ArrowDown}');
      expect(selected()).toEqual([2]);
      await user.keyboard('{Enter}');
      expect(screen.getByRole('group', {name: '슬라이드 편집'})).toBeTruthy();
    } finally {
      focus.mockRestore();
    }
  },
);

it('returns to the chosen slide after resizing and keeps the keys working', async () => {
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  try {
    const {current} = renderEditor(song(), {grid: true});
    const user = userEvent.setup();
    await user.click(row(1));
    const slider = screen.getByRole('slider', {name: '슬라이드 크기'});
    act(() => slider.focus());
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(row(1));
    await user.keyboard('{Delete}');
    expect(current.slides).toHaveLength(2);
  } finally {
    focus.mockRestore();
  }
});

it('returns to the chosen tile after fitting columns, but leaves focus on the trigger after cancellation', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const width = vi
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockReturnValue(1020);
  try {
    renderEditor(song());
    const user = userEvent.setup();
    await user.click(row(1));
    const fit = screen.getByRole('button', {name: '맞춤'});
    await user.click(fit);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(fit);
    await user.click(fit);
    await user.click(screen.getByRole('menuitem', {name: '가로 4칸'}));
    expect(row(1).hasAttribute('data-grid')).toBe(true);
    expect(document.activeElement).toBe(row(1));
    await user.click(fit);
    await user.click(screen.getByRole('menuitem', {name: '가로 3칸'}));
    expect(document.activeElement).toBe(row(1));
  } finally {
    width.mockRestore();
    focus.mockRestore();
  }
});

it('returns after the slider is released but lets a percentage field hand focus to another field', async () => {
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  try {
    renderEditor(song());
    const slider = screen.getByRole('slider', {name: '슬라이드 크기'});
    slider.setPointerCapture = vi.fn();
    act(() => slider.focus());
    fireEvent.pointerDown(slider, {button: 0, pointerId: 1});
    fireEvent.change(slider, {target: {value: '120'}});
    expect(document.activeElement).toBe(slider);
    fireEvent.pointerUp(window, {pointerId: 1});
    expect(document.activeElement).toBe(row(0));
    const percent = screen.getByRole('spinbutton', {
      name: '슬라이드 크기 백분율',
    });
    const user = userEvent.setup();
    await user.clear(percent);
    await user.type(percent, '90');
    await user.click(field(1, '가사'));
    expect(document.activeElement).toBe(field(1, '가사'));
  } finally {
    focus.mockRestore();
  }
});

it('has a field for each box of the theme that has a column', () => {
  renderEditor(song());
  expect(within(row(0)).getAllByRole('textbox')).toHaveLength(2);
  expect(field(0, '제목').value).toBe('새 노래');
  expect(field(1, '가사').value).toBe('새 아침을 노래해요\n함께 걸어요');
});

it('selects a row when Tab reaches its label chip and then its field', async () => {
  renderEditor(song());
  act(() => surface().focus());
  key('End');
  expect(selected()).toEqual([2]);
  await userEvent.tab();
  expect(document.activeElement).toBe(
    within(row(0)).getByRole('button', {name: '이름표 없음 1'}),
  );
  expect(selected()).toEqual([0]);
  await userEvent.tab();
  expect(document.activeElement).toBe(
    within(row(0)).getAllByRole('textbox')[0],
  );
  act(() => field(1, '가사').focus());
  await userEvent.tab({shift: true});
  expect(document.activeElement).toBe(
    within(row(0)).getAllByRole('textbox')[1],
  );
  expect(selected()).toEqual([0]);
});

it('tabs between text fields across rows and leaves the list after the last field', async () => {
  renderEditor([...song(), lyricsSlide(4, '다음 줄')]);
  const user = userEvent.setup();
  await user.click(field(2, '가사'));
  await user.tab();
  expect(document.activeElement).toBe(field(3, '가사'));
  expect(selected()).toEqual([3]);
  await user.tab({shift: true});
  expect(document.activeElement).toBe(field(2, '가사'));
  expect(selected()).toEqual([2]);
  await user.tab();
  await user.tab();
  expect(surface().contains(document.activeElement)).toBe(false);
  expect(selected()).toEqual([3]);
});

it('moves between fields of the same row and across different themes', async () => {
  renderEditor(song());
  const [first, second] = within(row(0)).getAllByRole('textbox');
  if (!first || !second) throw new Error('Missing title fields');
  act(() => first.focus());
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await userEvent.tab();
  expect(document.activeElement).toBe(field(1, '가사'));
  await userEvent.tab({shift: true});
  expect(document.activeElement).toBe(second);
});

it('tabs to the next field beyond the mounted rows', async () => {
  renderEditor(
    Array.from({length: 40}, (_, index) =>
      lyricsSlide(index + 1, String(index)),
    ),
  );
  const fields = surface().querySelectorAll<HTMLTextAreaElement>('textarea');
  const last = fields.item(fields.length - 1);
  const index = Number(
    last.closest('[data-song-slide]')?.getAttribute('data-slide-index'),
  );
  act(() => last.focus());
  await userEvent.tab();
  expect(document.activeElement).toBe(field(index + 1, '가사'));
  expect(selected()).toEqual([index + 1]);
});

it('leaves the first field backwards without stopping on its chip or consuming composition keys', async () => {
  renderEditor(song());
  const first = within(row(0)).getAllByRole('textbox')[0];
  if (!first) throw new Error('Missing first field');
  act(() => first.focus());
  expect(fireEvent.keyDown(first, {key: 'Tab', isComposing: true})).toBe(true);
  expect(document.activeElement).toBe(first);
  await userEvent.tab({shift: true});
  expect(document.activeElement).toBe(surface());
});

it('writes what is typed into the slide', async () => {
  const {current} = renderEditor(song());
  await userEvent.type(field(2, '가사'), ' 함께');
  expect(current.slides[2]?.texts).toEqual({가사: '빛을 따라가요 함께'});
});

it('keeps the first text of an empty box out of the file', async () => {
  const {current} = renderEditor(song());
  await userEvent.clear(field(2, '가사'));
  expect(current.slides[2]?.texts).toEqual({});
});

it('never joins a slide to the one before with Backspace at its start', () => {
  const {current} = renderEditor(song());
  for (const index of [1, 2]) {
    const input = field(index, '가사');
    caretAt(input, 0);
    fireEvent.keyDown(input, {key: 'Backspace'});
  }
  expect(current.slides).toHaveLength(3);
});

it('takes a pasted text with blank rows into the same slide', () => {
  const {current} = renderEditor(song());
  const input = field(2, '가사');
  caretAt(input, input.value.length);
  fireEvent.paste(input, {
    clipboardData: {getData: () => '\n첫째 줄\n\n둘째 줄'},
  });
  expect(current.slides).toHaveLength(3);
});

it('does not split a slide with Ctrl Enter', async () => {
  const {current} = renderEditor(song());
  const input = field(2, '가사');
  caretAt(input, 2);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(current.slides).toHaveLength(3);
});

it('keeps the caret in its text at the first and last row', () => {
  renderEditor(song());
  const input = field(1, '가사');
  caretAt(input, input.value.length);
  fireEvent.keyDown(input, {key: 'ArrowDown'});
  expect(document.activeElement).toBe(input);
  caretAt(input, 0);
  fireEvent.keyDown(input, {key: 'ArrowUp'});
  expect(document.activeElement).toBe(input);
});

it('selects with click, Shift, Ctrl, and the arrows', async () => {
  renderEditor(song());
  expect(selected()).toEqual([0]);
  const user = userEvent.setup();
  await user.click(row(1));
  expect(selected()).toEqual([1]);
  await user.keyboard('{Shift>}');
  await user.click(row(2));
  await user.keyboard('{/Shift}');
  expect(selected()).toEqual([1, 2]);
  await user.keyboard('{Control>}');
  await user.click(row(1));
  await user.keyboard('{/Control}');
  expect(selected()).toEqual([2]);
  await user.click(row(2));
  act(() => surface().focus());
  key('ArrowUp');
  expect(selected()).toEqual([1]);
});

it('leaves a text with Esc and then the editor', () => {
  const onBack = vi.fn();
  renderEditor(song(), {onBack});
  const input = field(1, '가사');
  caretAt(input, 0);
  fireEvent.keyDown(input, {key: 'Escape'});
  expect(document.activeElement).toBe(surface());
  expect(selected()).toEqual([1]);
  expect(onBack).not.toHaveBeenCalled();
  key('Escape');
  expect(onBack).toHaveBeenCalledOnce();
});

it('drops a range of slides to one before Esc leaves the editor', () => {
  const onBack = vi.fn();
  renderEditor(song(), {onBack});
  act(() => surface().focus());
  key('ArrowDown', {shiftKey: true});
  expect(selected()).toEqual([0, 1]);
  key('Escape');
  expect(selected()).toEqual([1]);
  expect(onBack).not.toHaveBeenCalled();
});

it('copies slides whole and pastes them with new ids and no hot key', async () => {
  const slides = [
    ...song(),
    lyricsSlide(4, '가', {hotKey: 'KeyQ', label: '후렴'}),
  ];
  const {current} = renderEditor(slides);
  const user = userEvent.setup();
  await user.click(row(3));
  act(() => surface().focus());
  await user.keyboard('{Control>}c{/Control}');
  await user.keyboard('{Control>}v{/Control}');
  await act(async () => {
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(current.slides).toHaveLength(5));
  const copy = current.slides[4];
  expect(copy).toMatchObject({texts: {가사: '가'}, label: '후렴'});
  expect(copy?.id).not.toBe(slideId(4));
  expect(copy?.hotKey).toBeUndefined();
  expect(selected()).toEqual([4]);
});

it('makes slides of a text copied in another program', async () => {
  const {current} = renderEditor(song());
  clipboard = '첫 장\n둘째 줄\n\n다음 장';
  await userEvent.click(row(2));
  act(() => surface().focus());
  await userEvent.keyboard('{Control>}v{/Control}');
  await vi.waitFor(() =>
    expect(textsOf(current.slides).slice(3)).toEqual([
      '첫 장\n둘째 줄',
      '다음 장',
    ]),
  );
});

it('duplicates, deletes, and undoes the selection', async () => {
  const {current} = renderEditor(song());
  const user = userEvent.setup();
  await user.click(row(1));
  act(() => surface().focus());
  await user.keyboard('{Control>}d{/Control}');
  expect(textsOf(current.slides)[2]).toBe('새 아침을 노래해요\n함께 걸어요');
  await user.keyboard('{Delete}');
  expect(current.slides).toHaveLength(3);
  expect(selected()).toEqual([2]);
  await user.keyboard('{Control>}z{/Control}');
  await user.keyboard('{Control>}z{/Control}');
  expect(current.slides).toEqual(song());
});

it('cuts the chosen slides to paste them elsewhere, and selects all', async () => {
  const {current} = renderEditor(song());
  const user = userEvent.setup();
  await user.click(row(2));
  act(() => surface().focus());
  await user.keyboard('{Control>}x{/Control}');
  expect(textsOf(current.slides)).not.toContain('빛을 따라가요');
  expect(current.slides).toHaveLength(2);
  await user.click(row(0));
  act(() => surface().focus());
  await user.keyboard('{Control>}v{/Control}');
  await vi.waitFor(() =>
    expect(textsOf(current.slides)[1]).toBe('빛을 따라가요'),
  );
  await user.keyboard('{Control>}a{/Control}');
  expect(selected()).toEqual([0, 1, 2]);
});

it.each([false, true])(
  'cuts several slides in one undo step with grid=%s',
  async grid => {
    const {current} = renderEditor(song(), {grid});
    const user = userEvent.setup();
    await user.click(row(1));
    fireEvent.click(row(2), {shiftKey: true});
    act(() => surface().focus());
    await user.keyboard('{Control>}x{/Control}');
    expect(current.slides).toEqual(song().slice(0, 1));
    expect(selected()).toEqual([0]);
    await user.keyboard('{Control>}z{/Control}');
    expect(current.slides).toEqual(song());
    await user.keyboard('{Control>}v{/Control}');
    await waitFor(() => expect(current.slides).toHaveLength(5));
  },
);

it('keeps read-only slides and the clipboard when cut is pressed', async () => {
  const {current} = renderEditor(song(), {readOnly: true});
  const user = userEvent.setup();
  await user.click(row(1));
  act(() => surface().focus());
  await user.keyboard('{Control>}x{/Control}');
  expect(current.slides).toEqual(song());
  expect(clipboard).toBe('');
});

it('deletes several chosen slides at once, as one step that 실행 취소 brings back', async () => {
  const {current} = renderEditor(song());
  const user = userEvent.setup();
  await user.click(row(1));
  await user.keyboard('{Shift>}');
  fireEvent.click(row(2), {shiftKey: true});
  await user.keyboard('{/Shift}');
  act(() => surface().focus());
  await user.keyboard('{Delete}');
  expect(current.slides).toHaveLength(1);
  await user.keyboard('{Control>}z{/Control}');
  expect(current.slides).toEqual(song());
});

describe('new slide', () => {
  const five = () => [1, 2, 3, 4, 5].map(id => lyricsSlide(id, String(id)));
  const add = () =>
    userEvent.click(screen.getByRole('button', {name: '슬라이드 추가'}));
  const shortcut = () => userEvent.keyboard('{Control>}m{/Control}');

  it('keeps the gap at the start when the add button takes focus', async () => {
    const {current} = renderEditor(five());
    await userEvent.click(
      screen.getByRole('button', {name: '슬라이드 1 앞에 삽입'}),
    );
    await add();
    expect(textsOf(current.slides)).toEqual(['', '1', '2', '3', '4', '5']);
    expect(selected()).toEqual([0]);
  });

  it('adds fourth when the button takes focus from the third slide of five', async () => {
    const {current} = renderEditor(five());
    const user = userEvent.setup();
    await user.click(row(2));
    await user.keyboard('{Control>}');
    await user.click(row(4));
    await user.keyboard('{/Control}');
    caretAt(field(2, '가사'), 1);
    await add();
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '4', '5']);
    expect(document.activeElement).toBe(field(3, '가사'));
  });

  it('adds at the gap with Ctrl M from the list and undoes in one step', async () => {
    const {current} = renderEditor(five());
    await userEvent.click(
      screen.getByRole('button', {name: '슬라이드 3 앞에 삽입'}),
    );
    await shortcut();
    expect(selected()).toEqual([2]);
    expect(document.activeElement).toBe(field(2, '가사'));
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(current.slides).toEqual(five());
  });

  it('adds and starts typing after the field with Ctrl M', async () => {
    const {current} = renderEditor(five());
    caretAt(field(2, '가사'), 1);
    await shortcut();
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '4', '5']);
    expect(document.activeElement).toBe(field(3, '가사'));
  });

  it('adds after the slide of the notes field in a notice', async () => {
    const {current} = renderEditor(five(), {
      source: {kind: 'notice', title: 'Notice'},
    });
    await userEvent.click(row(2));
    await userEvent.click(screen.getByRole('textbox', {name: '노트'}));
    await shortcut();
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '4', '5']);
    expect(document.activeElement).toBe(field(3, '가사'));
  });

  it('uses the gap for a menu without a row', async () => {
    const {current} = renderEditor(five());
    await userEvent.click(
      screen.getByRole('button', {name: '슬라이드 2 앞에 삽입'}),
    );
    fireEvent.contextMenu(surface());
    expect(screen.getAllByRole('menuitem')).toHaveLength(4);
    for (const name of [/붙여넣기/u, /실행 취소/u, /다시 실행/u]) {
      expect(screen.getByRole('menuitem', {name})).toBeDefined();
    }
    await userEvent.click(
      screen.getByRole('menuitem', {name: '슬라이드 추가'}),
    );
    expect(textsOf(current.slides)).toEqual(['1', '', '2', '3', '4', '5']);
    expect(document.activeElement).toBe(field(1, '가사'));
  });

  it('leaves a read-only deck intact on Ctrl M', async () => {
    const {current} = renderEditor(five(), {readOnly: true});
    act(() => surface().focus());
    await shortcut();
    expect(current.slides).toEqual(five());
  });

  it('keeps the grid focused and adds the next slide after the first with Ctrl M', async () => {
    const {current} = renderEditor(five(), {grid: true});
    await userEvent.click(row(2));
    act(() => row(2).focus());
    await shortcut();
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '4', '5']);
    expect(selected()).toEqual([3]);
    expect(document.activeElement).toBe(surface());
    expect(within(surface()).queryAllByRole('textbox')).toEqual([]);
    await shortcut();
    expect(selected()).toEqual([4]);
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '', '4', '5']);
    expect(document.activeElement).toBe(surface());
    await userEvent.keyboard('{ArrowLeft}');
    expect(selected()).toEqual([3]);
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(
      screen.getByRole('group', {name: '슬라이드 편집'}),
    );
  });

  it('keeps the grid focused after adding from the button and the menu', async () => {
    const {current} = renderEditor(five(), {grid: true});
    await add();
    expect(selected()).toEqual([1]);
    expect(document.activeElement).toBe(surface());
    fireEvent.contextMenu(row(2));
    expect(screen.getByRole('menuitem', {name: /^복사/u})).toBeDefined();
    await userEvent.click(
      screen.getByRole('menuitem', {name: '슬라이드 추가'}),
    );
    expect(selected()).toEqual([3]);
    expect(textsOf(current.slides)).toEqual(['1', '', '2', '', '3', '4', '5']);
    expect(document.activeElement).toBe(surface());
    expect(within(surface()).queryAllByRole('textbox')).toEqual([]);
  });

  it('opens the added slide in the large view and types into it', async () => {
    const {current} = renderEditor(five(), {grid: true});
    fireEvent.doubleClick(row(2));
    await shortcut();
    expect(textsOf(current.slides)).toEqual(['1', '2', '3', '', '4', '5']);
    expect(document.activeElement).toBe(
      screen.getByRole('group', {name: '슬라이드 편집'}),
    );
    await userEvent.keyboard('A');
    expect(current.slides[3]?.texts['가사']).toBe('A');
  });
});

it('adds a slide in the theme that follows the one before', async () => {
  const {current} = renderEditor(song());
  await userEvent.click(row(0));
  await userEvent.click(screen.getByRole('button', {name: '슬라이드 추가'}));
  expect(current.slides[1]?.theme).toBe(BUILT_IN_THEME_IDS.lyrics);
  expect(selected()).toEqual([1]);
});

it('shows pictures alone in the grid', () => {
  renderEditor(song(), {grid: true});
  expect(within(surface()).queryAllByRole('textbox')).toEqual([]);
  expect(document.querySelectorAll('[data-song-slide]')).toHaveLength(3);
});

describe('the large slide', () => {
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = () => false;
  });

  const large = () => screen.getByRole('group', {name: '슬라이드 편집'});
  function drawn(text: string): HTMLElement {
    const picture = large().querySelector<HTMLElement>('[data-theme-view]');
    if (picture === null) throw new Error('Missing picture');
    return within(picture).getByText(text);
  }
  function measureCanvas(text: HTMLElement): void {
    const canvas = text.closest('[data-kind="text"]')?.parentElement;
    if (canvas === null || canvas === undefined) {
      throw new Error('Missing canvas');
    }
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1920, 1080),
    );
  }
  const press = {pointerId: 1, isPrimary: true, button: 0, buttons: 1};
  const choose = (node: HTMLElement): void => {
    fireEvent.pointerDown(node, press);
    fireEvent.pointerUp(large(), press);
  };

  it.each(['list', 'inspector', 'large', 'notes'])(
    'restores the %s caret across undo, typing and redo',
    async kind => {
      const slide = lyricsSlide(1, 'First', {notes: 'First'});
      renderEditor([slide], {grid: kind === 'large', restore: true});
      if (kind === 'large') {
        fireEvent.doubleClick(row(0));
        choose(drawn('First'));
      }
      const input =
        kind === 'list'
          ? field(0, '가사')
          : (kind === 'large'
              ? within(large())
              : kind === 'notes'
                ? screen
                : inspector()
            ).getByRole<HTMLTextAreaElement>('textbox', {
              name: kind === 'notes' ? '노트' : '가사',
            });
      caretAt(input, 2);
      const user = userEvent.setup();
      const check = (value: string, at: number): void => {
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe(value);
        expect(input.selectionStart).toBe(at);
        expect(input.selectionEnd).toBe(at);
        expect(selected()).toEqual([0]);
      };
      await user.keyboard('x');
      check('Fixrst', 3);
      await user.keyboard('y');
      check('Fixyrst', 4);
      await user.keyboard('{Control>}z{/Control}');
      check('First', 2);
      await user.keyboard('q');
      check('Fiqrst', 3);
      await user.keyboard('{Control>}z{/Control}');
      check('First', 2);
      await user.keyboard('{Control>}y{/Control}');
      check('Fiqrst', 3);
    },
  );

  it.each([false, true])(
    'keeps the field on undoing a duplicate unless removed=%s',
    async removed => {
      renderEditor([lyricsSlide(1, 'First')], {restore: true});
      const user = userEvent.setup();
      await user.click(row(0));
      await user.keyboard('{Control>}d{/Control}');
      const input = field(removed ? 1 : 0, '가사');
      caretAt(input, 2);
      await user.keyboard('{Control>}z{/Control}');
      expect(selected()).toEqual([0]);
      if (removed) {
        await waitFor(() => expect(document.activeElement).toBe(surface()));
      } else {
        expect(document.activeElement).toBe(input);
        expect(input.selectionStart).toBe(2);
      }
    },
  );

  function openLyrics() {
    renderEditor([lyricsSlide(1, 'Lyrics')], {grid: true});
    fireEvent.doubleClick(row(0));
    const node = drawn('Lyrics').closest<HTMLElement>('[data-kind="text"]');
    const picture = node?.closest<HTMLElement>('[data-theme-view]');
    if (!node || !picture) throw new Error('Missing picture');
    choose(node);
    const input = within(large()).getByRole('textbox');
    return {node, picture, input};
  }

  it.each([false, true])(
    'follows a replacement picture with the field open and picture absent first %s',
    async late => {
      const {node, picture, input} = openLyrics();
      const replacement = picture.cloneNode(true);
      if (!(replacement instanceof HTMLElement)) {
        throw new Error('Missing picture');
      }
      const box = replacement.querySelector<HTMLElement>('[data-kind="text"]');
      if (!box) throw new Error('Missing box');
      box.removeAttribute('data-slide-edit-box');
      box.style.fontSize = '37px';
      if (late) {
        fireEvent.keyDown(input, {key: 'Escape'});
        picture.remove();
        fireEvent.keyDown(large(), {key: 'Enter'});
        expect(within(large()).getByRole('textbox')).toBeTruthy();
        large().append(replacement);
      } else picture.replaceWith(replacement);
      await waitFor(() =>
        expect(box.hasAttribute('data-slide-edit-box')).toBe(true),
      );
      const field = within(large()).getByRole('textbox');
      expect(field.style.fontSize).toBe('37px');
      expect(node.isConnected).toBe(false);
      // NOTE(0913vision): Finish the initial placement before counting writes from the redraws.
      fireEvent.pointerDown(field, press);
      await Promise.resolve();
      const writes = vi.fn();
      const observer = new MutationObserver(writes);
      observer.observe(field, {attributes: true, attributeFilter: ['style']});
      try {
        for (let i = 0; i < 20; i++) box.replaceChildren(...box.children);
        await Promise.resolve();
        await Promise.resolve();
        expect(writes).not.toHaveBeenCalled();
      } finally {
        observer.disconnect();
      }
    },
  );

  it('places the field before the press and resolves the caret on the newly drawn letter', () => {
    const {node, input} = openLyrics();
    node.style.fontSize = '45px';
    fireEvent.pointerDown(input, press);
    expect(input.style.fontSize).toBe('45px');
    const hit = vi.fn(() => ({
      offsetNode: node.firstElementChild?.firstChild,
      offset: 2,
    }));
    Object.defineProperty(document, 'caretPositionFromPoint', {
      value: hit,
      configurable: true,
    });
    try {
      node.style.fontSize = '48px';
      fireEvent.mouseDown(input, {
        button: 0,
        detail: 0,
        clientX: 30,
        clientY: 20,
      });
      expect(input.style.fontSize).toBe('48px');
      expect(input).toHaveProperty('selectionStart', 2);
    } finally {
      Reflect.deleteProperty(document, 'caretPositionFromPoint');
    }
  });

  it('warns once for a missing box even across presses and text writes', async () => {
    const {node, input} = openLyrics();
    const write = vi.fn();
    vi.stubGlobal('llp', mockLlpApi({log: {write}}));
    try {
      node.remove();
      await Promise.resolve();
      fireEvent.pointerDown(input, press);
      fireEvent.pointerDown(input, press);
      expect(write).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledWith(
        expect.objectContaining({level: 'warn'}),
      );
      expect(JSON.stringify(write.mock.calls)).toContain('drawn');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(['list', 'inspector', 'large'])(
    'keeps list levels in the %s field',
    kind => {
      const slide = slideOf(1, 'notice', {texts: {내용: 'First\nSecond'}});
      renderEditor([slide], {
        grid: kind === 'large',
        source: {kind: 'notice', title: 'Notice'},
      });
      if (kind === 'large') {
        fireEvent.doubleClick(row(0));
        choose(drawn('Second'));
      }
      const input =
        kind === 'list'
          ? field(0, '내용')
          : (kind === 'large' ? within(large()) : inspector()).getByRole(
              'textbox',
              {name: '내용'},
            );
      if (!(input instanceof HTMLTextAreaElement)) {
        throw new Error('Missing field');
      }
      caretAt(input, 6);
      expect(fireEvent.keyDown(input, {key: 'Tab'})).toBe(false);
      expect(input.value).toBe('First\n\tSecond');
      caretAt(input, 9);
      fireEvent.keyDown(input, {key: 'Tab'});
      expect(input.value).toBe('First\n\tSecond');
      fireEvent.keyDown(input, {
        key: 'ArrowRight',
        altKey: true,
        shiftKey: true,
      });
      expect(input.value).toBe('First\n\t\tSecond');
      fireEvent.keyDown(input, {key: 'Enter'});
      expect(input.value).toBe('First\n\t\tSe\n\t\tcond');
      fireEvent.keyDown(input, {key: 'Backspace'});
      expect(input.value).toBe('First\n\t\tSe\n\tcond');
      fireEvent.keyDown(input, {key: 'Tab', shiftKey: true});
      expect(input.value).toBe('First\n\t\tSe\ncond');
    },
  );

  function openNotice(scaled: boolean) {
    renderEditor([slideOf(1, 'notice', {texts: {내용: 'First\n\tSecond'}})], {
      grid: true,
      source: {kind: 'notice', title: 'Notice'},
    });
    if (scaled) {
      const {themes} = useThemes.getState();
      const theme = builtIn(BUILT_IN_THEME_IDS.notice);
      const audience = theme.screens.audience;
      if (!themes || audience.mode !== 'own') throw new Error('Missing notice');
      const elements = audience.elements.map(element =>
        element.kind === 'text'
          ? {
              ...element,
              style: {
                ...element.style,
                levels: [
                  {indent: 60, scale: 0.8, bullet: 'circle' as const},
                  {indent: 60, scale: 1, bullet: 'disc' as const},
                ],
              },
            }
          : element,
      );
      const updated = {
        ...theme,
        screens: {...theme.screens, audience: {...audience, elements}},
      };
      act(() =>
        useThemes.setState({
          themes: {...themes, themes: [updated, ...themes.themes]},
        }),
      );
    }
    fireEvent.doubleClick(row(0));
    choose(drawn('Second'));
    const input = within(large()).getByRole('textbox', {name: '내용'});
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing field');
    }
    return input;
  }

  it.each([false, true])(
    'draws a single caret with scaled levels %s',
    scaled => {
      const input = openNotice(scaled);
      expect(getComputedStyle(input).caretColor).toBe('rgba(0, 0, 0, 0)');
      expect(large().querySelectorAll('[data-picture-caret]')).toHaveLength(1);
      expect(
        large()
          .querySelector('[data-slide-box-selection]')
          ?.hasAttribute('data-typing'),
      ).toBe(true);
    },
  );

  it('keeps the scaled caret on window blur and clears it on field blur', () => {
    const input = openNotice(true);
    const layer = input.previousElementSibling;
    const rects = vi
      .spyOn(Range.prototype, 'getClientRects')
      .mockImplementation(function (this: Range) {
        const rect = new DOMRect(this.startOffset * 10, 0, 0, 20);
        return Object.assign([rect], {
          item: (index: number) => (index === 0 ? rect : null),
        });
      });
    try {
      expect(getComputedStyle(input).caretColor).toBe('rgba(0, 0, 0, 0)');
      for (const event of [
        'selectionchange',
        'input',
        'keyup',
        'pointerup',
        'scroll',
        'compositionupdate',
        'compositionend',
      ]) {
        caretAt(input, input.value.length);
        fireEvent(input, new Event(event));
        expect(layer?.childElementCount).toBe(1);
        expect(layer?.firstElementChild?.getAttribute('style')).toContain(
          'left: 60px',
        );
        caretAt(input, 2);
        fireEvent(input, new Event(event));
        expect(layer?.childElementCount).toBe(1);
        expect(layer?.firstElementChild?.getAttribute('style')).toContain(
          'left: 20px',
        );
      }
      fireEvent.blur(window);
      expect(layer?.childElementCount).toBe(1);
      fireEvent.focus(window);
      expect(layer?.childElementCount).toBe(1);
      fireEvent.blur(input);
      expect(layer?.childElementCount).toBe(0);
    } finally {
      rects.mockRestore();
    }
  });

  it('replaces the caret after a trailing space and maps presses, dragging and multiple clicks to the picture', () => {
    const text = '1) text\n     word \n2) text\n     word';
    renderEditor([slideOf(1, 'scripture', {texts: {본문: text}})], {
      grid: true,
      source: {kind: 'bible', title: 'Bible', passage: 'John 1:1'},
    });
    fireEvent.doubleClick(row(0));
    const box = drawn('1) text').closest('[data-kind="text"]');
    if (!box) throw new Error('Missing text');
    choose(drawn('1) text'));
    const input = within(large()).getByRole('textbox', {name: '본문'});
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing field');
    }
    expect(getComputedStyle(input).caretColor).toBe('rgba(0, 0, 0, 0)');
    const rects = vi
      .spyOn(Range.prototype, 'getClientRects')
      .mockImplementation(function (this: Range) {
        const rect = new DOMRect(
          this.startOffset * 10,
          0,
          (this.endOffset - this.startOffset) * 10,
          20,
        );
        return Object.assign([rect], {
          item: (index: number) => (index === 0 ? rect : null),
        });
      });
    let line = 1;
    let offset = 10;
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => ({offsetNode: box.children[line]?.firstChild, offset}),
    });
    const mark = () =>
      large().querySelector<HTMLElement>('[data-picture-caret]');
    try {
      fireEvent.pointerDown(input, press);
      expect(input.selectionStart).toBe(18);
      const before = mark();
      expect(before?.style.left).toBe('100px');
      expect(before?.style.width).toBe('1.5px');
      line = 3;
      offset = 9;
      fireEvent.pointerDown(input, press);
      expect(input.selectionStart).toBe(text.length);
      expect(mark()?.style.left).toBe('90px');
      expect(before?.isConnected).toBe(false);
      expect(input.previousElementSibling?.childElementCount).toBe(1);
      const previous = mark();
      fireEvent.keyDown(input, {key: 'ArrowLeft'});
      expect(mark()).not.toBe(previous);
      line = 0;
      offset = 1;
      fireEvent.pointerDown(input, press);
      expect(input.selectionStart).toBe(1);
      line = 1;
      offset = 3;
      fireEvent.pointerMove(input, press);
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 11]);
      expect(mark()).toBeNull();
      fireEvent.pointerUp(input, press);
      line = 2;
      offset = 2;
      fireEvent.pointerDown(input, {...press, shiftKey: true});
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 21]);
      line = 1;
      offset = 7;
      fireEvent.mouseDown(input, {button: 0, detail: 2});
      expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe(
        'word',
      );
      fireEvent.mouseDown(input, {button: 0, detail: 3});
      expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe(
        '     word ',
      );
      fireEvent.blur(input);
      expect(mark()).toBeNull();
    } finally {
      rects.mockRestore();
      Reflect.deleteProperty(document, 'caretPositionFromPoint');
    }
  });

  it.each([
    '\nFirst\nSecond',
    'First\nSecond\n\n',
    '   First\nSecond',
    '\n   First\nSecond  \n\n',
  ])('maps clicks and the caret to the typed rows for %j', text => {
    renderEditor([lyricsSlide(1, text)], {grid: true});
    fireEvent.doubleClick(row(0));
    const first = drawn('First');
    const last = drawn('Second');
    choose(first);
    const input = within(large()).getByRole('textbox', {name: '가사'});
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing field');
    }
    const rects = vi
      .spyOn(Range.prototype, 'getClientRects')
      .mockImplementation(function (this: Range) {
        const rect = new DOMRect(this.startOffset * 10, 0, 0, 20);
        return Object.assign([rect], {
          item: (index: number) => (index === 0 ? rect : null),
        });
      });
    let target = first;
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => ({offsetNode: target.firstChild, offset: 2}),
    });
    const caret = () =>
      large().querySelector<HTMLElement>('[data-picture-caret]');
    try {
      fireEvent.pointerDown(input, press);
      expect(input.selectionStart).toBe(
        text.lastIndexOf('\n', text.indexOf('First')) + 3,
      );
      target = last;
      fireEvent.pointerDown(input, press);
      expect(input.selectionStart).toBe(text.indexOf('Second') + 2);
      caretAt(input, 0);
      fireEvent(input, new Event('selectionchange'));
      expect(caret()?.style.left).toBe('0px');
      caretAt(input, text.length);
      fireEvent(input, new Event('selectionchange'));
      expect(caret()?.style.left).toBe(text.endsWith('\n') ? '0px' : '60px');
      expect(input.previousElementSibling?.childElementCount).toBe(1);
    } finally {
      rects.mockRestore();
      Reflect.deleteProperty(document, 'caretPositionFromPoint');
    }
  });

  it('maps a click through pasted controls, spaces, tabs and a final newline', () => {
    const {input} = openLyrics();
    const pasted =
      'A\r\nB\rC\vD\f\tE\u00a0\u200b\u200c\u200d\u2060\ufeff\u3000\tF  \n';
    const clean = 'A\nB\nC\nD\n\tE\u00a0\u3000\tF  \n';
    fireEvent.change(input, {target: {value: pasted}});
    expect(input).toHaveProperty('value', clean);
    const rowNode = large().querySelector('[data-kind="text"]')?.children[4];
    expect(rowNode?.textContent).toBe('\tE\u00a0\u3000\tF  ');
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => ({
        offsetNode: rowNode?.firstChild,
        offset: 5,
      }),
    });
    try {
      fireEvent.mouseDown(input, {
        button: 0,
        detail: 0,
        clientX: 20,
        clientY: 10,
      });
      expect(input).toHaveProperty('selectionStart', clean.indexOf('F'));
    } finally {
      Reflect.deleteProperty(document, 'caretPositionFromPoint');
    }
  });

  it('keeps the large picture responsive after clicking a bulleted paragraph', async () => {
    const counts: number[] = [];
    const NativeObserver = MutationObserver;
    // NOTE(0913vision): Stop a runaway observer so a regression fails the test instead of
    // starving the timer and hanging the entire worker.
    class MockCountedObserver extends NativeObserver {
      constructor(callback: MutationCallback) {
        const index = counts.push(0) - 1;
        super((records, observer) => {
          const count = (counts[index] ?? 0) + 1;
          counts[index] = count;
          if (count > 5) {
            observer.disconnect();
            return;
          }
          callback(records, observer);
        });
      }
    }
    vi.stubGlobal('MutationObserver', MockCountedObserver);
    const slide = slideOf(1, 'notice', {texts: {내용: 'First\nSecond'}});
    renderEditor([slide], {
      grid: true,
      source: {kind: 'notice', title: 'Notice'},
    });
    fireEvent.doubleClick(row(0));
    choose(drawn('Second'));
    await new Promise<void>(resolve => setTimeout(resolve, 2_000));
    const input = within(large()).getByRole('textbox', {name: '내용'});
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing field');
    }
    expect(document.activeElement).toBe(input);
    expect(counts.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
    const user = userEvent.setup();
    await user.keyboard('{Enter}');
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
    const marker = large().querySelector<HTMLElement>(
      `[aria-hidden="true"].${bulletClass}`,
    );
    expect(marker?.hidden).toBe(false);
    expect(row(0).querySelectorAll(`.${bulletClass}`)).toHaveLength(2);
    await user.keyboard('A');
    expect(marker?.hidden).toBe(true);
    expect(drawn('A').className).toBe(bulletClass);
    await user.keyboard('{Backspace}');
    expect(marker?.hidden).toBe(false);
    caretAt(input, 2);
    fireEvent(input, new Event('selectionchange'));
    expect(marker?.hidden).toBe(true);
  });

  it('positions the grid when it was enabled before the large slide opens', async () => {
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    bounds.mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-theme-canvas]')
        ? new DOMRect(20, 10, 960, 540)
        : new DOMRect();
    });
    seedCanvasGrid({canvasGrid: {show: true, snap: false, spacingPercent: 10}});
    try {
      renderEditor([lyricsSlide(1, 'Lyrics')], {grid: true});
      fireEvent.doubleClick(row(0));
      await waitFor(() => {
        const grid = large().querySelector('[data-canvas-grid]')?.parentElement;
        expect(grid?.style.width).toBe('960px');
        expect(grid?.style.height).toBe('540px');
      });
    } finally {
      bounds.mockRestore();
      act(() => seedCanvasGrid({}));
    }
  });

  it('aligns a picture from the design inspector and undoes one frame edit', async () => {
    const theme = builtIn(BUILT_IN_THEME_IDS.notice);
    const layout = theme.screens.audience;
    const image =
      layout.mode === 'own'
        ? layout.elements.find(element => element.kind === 'picture')
        : undefined;
    if (image === undefined) throw new Error('Missing picture');
    const key = elementFrameKey(theme.id, 'audience', image.id);
    const frame = {x: 21, y: 50, w: 300, h: 150};
    const slide = slideOf(1, 'notice', {elementFrames: {[key]: frame}});
    const {current} = renderEditor([slide], {grid: true});
    fireEvent.doubleClick(row(0));
    await openTab('디자인');
    const center = inspector().getByRole('button', {name: '가운데 맞춤'});
    expect(center.getAttribute('aria-disabled')).toBe('true');
    const picture = large().querySelector('[data-kind="picture"]');
    if (!(picture instanceof HTMLElement)) {
      throw new Error('Missing rendered picture');
    }
    choose(picture);
    expect(center.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(center);
    expect(current.slides[0]?.elementFrames?.[key]).toEqual({...frame, x: 810});
    fireEvent.keyDown(center, {key: 'z', ctrlKey: true});
    expect(current.slides[0]).toEqual(slide);
  });

  async function expectEscapeOrder(
    user: ReturnType<typeof userEvent.setup>,
    onBack: () => void,
  ): Promise<void> {
    expect(document.activeElement).toBe(large());
    expect(large().querySelectorAll('[data-box-handle]')).toHaveLength(8);
    expect(onBack).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
    expect(document.activeElement).toBe(row(2));
    expect(onBack).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onBack).toHaveBeenCalledOnce();
  }

  it('undoes a run of size steps and an Enter commit in the inspector', async () => {
    const user = userEvent.setup();
    const {current} = renderEditor(song(), {grid: true});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    await openTab('디자인');
    const input = inspector().getByRole('spinbutton', {name: '크기'});
    const start = Number(input.getAttribute('aria-valuenow'));
    await user.click(input);
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(current.slides[2]?.boxOverrides?.['가사']?.size).toBe(start + 3);
    await user.keyboard('{Control>}z{/Control}');
    expect(input).toHaveProperty('value', String(start));
    await user.clear(input);
    await user.type(input, '96');
    expect(
      fireEvent.keyDown(input, {key: 'z', code: 'KeyZ', ctrlKey: true}),
    ).toBe(true);
    await user.keyboard('{Enter}{Control>}z{/Control}');
    expect(input).toHaveProperty('value', String(start));
    expect(document.activeElement).toBe(input);
  });

  it('commits the box color with Enter and leaves the field first with Esc', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const {current} = renderEditor(song(), {grid: true, onBack});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    await openTab('디자인');
    const color = inspector().getByRole('textbox', {name: '글꼴 색'});
    await user.clear(color);
    await user.type(color, '#F5D570{Enter}');
    expect(current.slides[2]?.boxOverrides?.['가사']?.color).toBe('#F5D570');
    expect(document.activeElement).toBe(color);
    await user.keyboard('{Escape}');
    await expectEscapeOrder(user, onBack);
  });

  it.each(['글꼴 색', '크기'] as const)(
    'discards an uncommitted %s value before returning focus to the box',
    async name => {
      const user = userEvent.setup();
      const onBack = vi.fn();
      const {current} = renderEditor(song(), {grid: true, onBack});
      fireEvent.doubleClick(row(2));
      choose(drawn('빛을 따라가요'));
      await openTab('디자인');
      const input = inspector().getByRole(
        name === '크기' ? 'spinbutton' : 'textbox',
        {name},
      );
      if (!(input instanceof HTMLInputElement)) throw new Error('Not an input');
      const original = input.value;
      await user.clear(input);
      await user.type(input, name === '크기' ? '96' : '#AABBCC');
      await user.keyboard('{Escape}');
      expect(input).toHaveProperty('value', original);
      expect(current.slides[2]?.boxOverrides).toBeUndefined();
      expect(document.activeElement).toBe(input);
      await user.keyboard('{Escape}');
      await expectEscapeOrder(user, onBack);
    },
  );

  it('closes the color picker with Esc and returns focus to the selected box', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const {current} = renderEditor(song(), {grid: true, onBack});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    await openTab('디자인');
    await user.click(inspector().getByRole('button', {name: '글꼴 색 선택…'}));
    const dialog = screen.getByRole('dialog', {name: '글꼴 색 선택'});
    await user.click(within(dialog).getByRole('slider', {name: '빨강'}));
    await user.keyboard('{ArrowLeft}{Escape}');
    expect(screen.queryByRole('dialog', {name: '글꼴 색 선택'})).toBeNull();
    expect(current.slides[2]?.boxOverrides).toBeUndefined();
    await expectEscapeOrder(user, onBack);
  });

  it('leaves an inspector text field without closing the large slide', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    renderEditor(song(), {grid: true, onBack});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    await user.click(inspector().getByRole('textbox', {name: '가사'}));
    await user.keyboard('{Escape}');
    await expectEscapeOrder(user, onBack);
  });

  it('edits a slide on its picture and returns focus to the mounted grid', async () => {
    const {current} = renderEditor(song(), {grid: true});
    const thumbnail = row(2);
    const picture = thumbnail.querySelector('[data-theme-view]');
    fireEvent.doubleClick(thumbnail);
    expect(thumbnail.closest('[inert]')).not.toBeNull();
    expect(thumbnail.querySelector('[data-theme-view]')).toBe(picture);
    expect(selected()).toEqual([2]);
    choose(drawn('빛을 따라가요'));
    const input = within(large()).getByRole('textbox', {name: '가사'});
    expect(document.activeElement).toBe(input);
    expect(input).toHaveProperty('selectionStart', '빛을 따라가요'.length);
    expect(input).toHaveProperty('selectionEnd', '빛을 따라가요'.length);
    expect(large().querySelectorAll('[data-box-handle]')).toHaveLength(8);
    expect(
      inspector().getByRole('tab', {name: '내용', selected: true}),
    ).toBeTruthy();
    expect(input).toHaveProperty('value', '빛을 따라가요');
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(input);
    expect(current.slides[2]?.texts['가사']).toBe('빛을 따라가요\n');
    fireEvent.change(input, {target: {value: '바뀐 가사'}});
    expect(current.slides[2]?.texts['가사']).toBe('바뀐 가사');
    expect(inspector().getByRole('textbox', {name: '가사'})).toHaveProperty(
      'value',
      '바뀐 가사',
    );
    fireEvent.keyDown(input, {key: 'z', ctrlKey: true});
    expect(input).toHaveProperty('value', '빛을 따라가요');
    fireEvent.keyDown(input, {key: 'Escape'});
    expect(large().querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(large());
    fireEvent.keyDown(large(), {key: 'Escape'});
    expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
    expect(row(2)).toBe(thumbnail);
    expect(thumbnail.closest('[inert]')).toBeNull();
    expect(selected()).toEqual([2]);
    expect(document.activeElement).toBe(thumbnail);
  });

  it('undoes the whole picture typing run after leaving and paging through the large view', async () => {
    const frame = {x: 50, y: 80, w: 800, h: 150};
    const slides = [
      lyricsSlide(1, 'First', {boxOverrides: {가사: {frame}}}),
      lyricsSlide(2, 'Last'),
    ];
    const {current} = renderEditor(slides, {grid: true});
    fireEvent.doubleClick(row(0));
    choose(drawn('First'));
    const user = userEvent.setup();
    await user.keyboard(' QA74{Escape}');
    expect(current.slides[0]?.texts['가사']).toBe('First QA74');
    expect(current.slides[0]?.boxOverrides?.['가사']?.frame).toEqual(frame);
    await user.keyboard('{PageDown}');
    expect(drawn('Last')).toBeTruthy();
    await user.keyboard('{PageUp}');
    expect(drawn('First QA74')).toBeTruthy();
    await user.keyboard('{Escape}{Control>}z{/Control}');
    expect(current.slides).toEqual(slides);
  });

  it('keeps the box selected after Escape and undoes each nudge run once', async () => {
    const frame = {x: 50, y: 80, w: 800, h: 150};
    const {current} = renderEditor(
      [lyricsSlide(1, 'Lyrics', {boxOverrides: {가사: {frame}}})],
      {grid: true},
    );
    fireEvent.doubleClick(row(0));
    await openTab('디자인');
    const text = drawn('Lyrics');
    measureCanvas(text);
    choose(text);
    const input = within(large()).getByRole('textbox', {name: '가사'});
    const clock = vi.spyOn(Date, 'now').mockReturnValue(9_999);
    fireEvent.change(input, {target: {value: 'Edited lyrics'}});
    fireEvent.keyDown(input, {key: 'Escape'});
    const host = large();
    expect(document.activeElement).toBe(host);
    expect(within(host).queryByRole('textbox')).toBeNull();
    expect(host.querySelector('[data-box-edge="n"]')).toBeTruthy();
    expect(host.querySelectorAll('[data-box-handle]')).toHaveLength(8);
    expect(
      inspector().getByRole('tab', {name: '디자인', selected: true}),
    ).toBeTruthy();
    expect(inspector().getByRole('button', {name: '굵게'})).toBeTruthy();

    clock.mockReturnValue(10_000);
    const saved = () => current.slides[0]?.boxOverrides?.['가사']?.frame;
    fireEvent.keyDown(host, {key: 'ArrowRight'});
    expect(saved()).toEqual({...frame, x: 51});
    clock.mockReturnValue(10_999);
    fireEvent.keyDown(host, {key: 'ArrowUp', shiftKey: true});
    const firstRun = {...frame, x: 51, y: 70};
    expect(saved()).toEqual(firstRun);

    clock.mockReturnValue(11_999);
    fireEvent.keyDown(host, {key: 'ArrowLeft', shiftKey: true});
    fireEvent.keyDown(host, {key: 'ArrowDown'});
    expect(saved()).toEqual({...frame, x: 41, y: 71});
    fireEvent.keyDown(host, {key: 'z', ctrlKey: true});
    expect(saved()).toEqual(firstRun);
    fireEvent.keyDown(host, {key: 'z', ctrlKey: true});
    expect(saved()).toEqual(frame);
    expect(current.slides[0]?.texts['가사']).toBe('Edited lyrics');
    fireEvent.keyDown(host, {key: 'z', ctrlKey: true});
    expect(current.slides[0]?.texts['가사']).toBe('Lyrics');
  });

  it('disables previous at the first pageable slide after a leading title', () => {
    renderEditor(
      [slideOf(1, 'title'), lyricsSlide(2, 'First'), lyricsSlide(3, 'Last')],
      {grid: true},
    );
    fireEvent.doubleClick(row(1));
    const previous = screen.getByRole<HTMLButtonElement>('button', {
      name: '이전 슬라이드',
    });
    const next = screen.getByRole<HTMLButtonElement>('button', {
      name: '다음 슬라이드',
    });
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    fireEvent.keyDown(large(), {key: 'PageUp'});
    expect(selected()).toEqual([1]);
    fireEvent.click(next);
    expect(previous.disabled).toBe(false);
    fireEvent.click(
      within(screen.getByRole('group', {name: '슬라이드 탐색'})).getByRole(
        'button',
        {name: /^슬라이드 1/u},
      ),
    );
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    fireEvent.click(next);
    expect(selected()).toEqual([1]);
  });

  it('disables next at the last pageable slide before a trailing title', () => {
    renderEditor(
      [lyricsSlide(1, 'First'), lyricsSlide(2, 'Last'), slideOf(3, 'title')],
      {grid: true},
    );
    key('Enter');
    const previous = screen.getByRole<HTMLButtonElement>('button', {
      name: '이전 슬라이드',
    });
    const next = screen.getByRole<HTMLButtonElement>('button', {
      name: '다음 슬라이드',
    });
    expect(next.disabled).toBe(false);
    fireEvent.keyDown(large(), {key: 'PageDown'});
    expect(next.disabled).toBe(true);
    expect(previous.disabled).toBe(false);
    fireEvent.keyDown(large(), {key: 'PageDown'});
    expect(selected()).toEqual([1]);
    fireEvent.click(
      within(screen.getByRole('group', {name: '슬라이드 탐색'})).getByRole(
        'button',
        {name: /^슬라이드 3/u},
      ),
    );
    expect(next.disabled).toBe(true);
    expect(previous.disabled).toBe(false);
    fireEvent.click(previous);
    expect(selected()).toEqual([1]);
  });

  it('keeps the column mounted and pages past titles while allowing a direct title click', async () => {
    renderEditor(
      [lyricsSlide(1, 'First'), slideOf(2, 'title'), lyricsSlide(3, 'Last')],
      {grid: true},
    );
    key('Enter');
    const column = screen.getByRole('group', {name: '슬라이드 탐색'});
    const tiles = within(column).getAllByRole('button');
    const previous = screen.getByRole('button', {name: '이전 슬라이드'});
    const next = screen.getByRole('button', {name: '다음 슬라이드'});
    expect(previous.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(previous);
    expect(selected()).toEqual([0]);
    const user = userEvent.setup();
    await user.click(next);
    expect(selected()).toEqual([2]);
    expect(document.activeElement).toBe(large());
    expect(screen.getByText('3 / 3')).toBeTruthy();
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(tiles[2]?.getAttribute('aria-current')).toBe('true');
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenLastCalledWith({
      block: 'nearest',
      inline: 'nearest',
    });
    await user.click(next);
    expect(selected()).toEqual([2]);
    await user.click(
      within(column).getByRole('button', {name: /^슬라이드 2/u}),
    );
    expect(selected()).toEqual([1]);
    expect(document.activeElement).toBe(large());
    await user.keyboard('{PageUp}');
    expect(screen.getByRole('group', {name: '슬라이드 탐색'})).toBe(column);
    expect(within(column).getAllByRole('button')[0]).toBe(tiles[0]);
    expect(tiles[0]?.getAttribute('aria-current')).toBe('true');
  });

  it('keeps the editing box and clamps its caret when clicking another slide', async () => {
    const {current} = renderEditor(
      [lyricsSlide(1, 'First'), lyricsSlide(2, 'End')],
      {grid: true},
    );
    key('Enter');
    choose(drawn('First'));
    const input = () =>
      within(large()).getByRole<HTMLTextAreaElement>('textbox', {name: '가사'});
    caretAt(input(), 4);
    const user = userEvent.setup();
    await user.keyboard('x');
    const column = screen.getByRole('group', {name: '슬라이드 탐색'});
    await user.click(
      within(column).getByRole('button', {name: /^슬라이드 2/u}),
    );
    expect(document.activeElement).toBe(input());
    expect(input().selectionStart).toBe(3);
    await user.keyboard('!');
    expect(textsOf(current.slides)).toEqual(['Firsxt', 'End!']);
    await user.click(screen.getByRole('button', {name: '이전 슬라이드'}));
    expect(document.activeElement).toBe(input());
    expect(input().selectionStart).toBe(4);
    expect(column.textContent).toContain('End!');
  });

  it('returns focus to the picture when the destination has no matching box', async () => {
    renderEditor([lyricsSlide(1, 'First'), slideOf(2, 'title')], {grid: true});
    key('Enter');
    choose(drawn('First'));
    const column = screen.getByRole('group', {name: '슬라이드 탐색'});
    await userEvent.click(
      within(column).getByRole('button', {name: /^슬라이드 2/u}),
    );
    expect(document.activeElement).toBe(large());
    fireEvent.keyDown(large(), {key: 'PageUp'});
    expect(drawn('First')).toBeTruthy();
    expect(document.activeElement).toBe(large());
  });

  it('opens with Enter and moves past a title before returning with Escape', () => {
    renderEditor(
      [lyricsSlide(1, 'First'), slideOf(2, 'title'), lyricsSlide(3, 'Last')],
      {grid: true},
    );
    key('Enter');
    expect(drawn('First')).toBeTruthy();
    fireEvent.keyDown(large(), {key: 'PageDown'});
    expect(drawn('Last')).toBeTruthy();
    expect(selected()).toEqual([2]);
    fireEvent.keyDown(large(), {key: 'PageUp'});
    expect(drawn('First')).toBeTruthy();
    fireEvent.keyDown(large(), {key: 'Escape'});
    expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
    expect(document.activeElement).toBe(row(0));
  });

  it.each([true, false])(
    'returns to the mounted slide surface with Back (grid: %s)',
    grid => {
      const onBack = vi.fn();
      renderEditor(song(), {grid, onBack});
      const thumbnail = row(1).querySelector('[data-editor-thumbnail]');
      if (thumbnail === null) throw new Error('Missing thumbnail');
      const viewport = row(1).closest('[data-view]');
      const previousRow = row(2);
      if (!grid) {
        fireEvent.doubleClick(field(1, '가사'));
        expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
      }
      fireEvent.doubleClick(thumbnail);
      expect(drawn('새 아침을 노래해요')).toBeTruthy();
      fireEvent.keyDown(large(), {key: 'PageDown'});
      fireEvent.click(screen.getByRole('button', {name: '뒤로'}));
      expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
      expect(row(2)).toBe(previousRow);
      expect(row(2).closest('[data-view]')).toBe(viewport);
      expect(selected()).toEqual([2]);
      expect(document.activeElement).toBe(row(2));
      expect(onBack).not.toHaveBeenCalled();
    },
  );

  it.each(['letterbox', 'padding'])(
    'clears selection on pointer down in the %s',
    margin => {
      const onBack = vi.fn();
      renderEditor(song(), {grid: true, onBack});
      fireEvent.doubleClick(row(2));
      const text = drawn('빛을 따라가요');
      choose(text);
      expect(within(large()).getByRole('textbox', {name: '가사'})).toBeTruthy();
      expect(
        text.closest('[data-kind="text"]')?.hasAttribute('data-slide-editing'),
      ).toBe(false);
      const target = margin === 'letterbox' ? large() : large().parentElement;
      if (target === null) throw new Error('Missing margin');
      fireEvent.pointerDown(target, press);
      expect(within(large()).queryByRole('textbox')).toBeNull();
      expect(large().querySelector('[data-box-handle]')).toBeNull();
      expect(document.activeElement).toBe(large());
      expect(onBack).not.toHaveBeenCalled();
    },
  );

  it('keeps the large slide open when an arrow key is pressed outside a field', () => {
    renderEditor([lyricsSlide(1, 'First'), lyricsSlide(2, 'Last')], {
      grid: true,
    });
    fireEvent.doubleClick(row(0));
    fireEvent.keyDown(large(), {key: 'ArrowRight'});
    expect(drawn('First')).toBeTruthy();
    expect(selected()).toEqual([0]);

    fireEvent.keyDown(large(), {key: 'PageDown'});
    fireEvent.keyDown(large(), {key: 'ArrowLeft'});
    expect(drawn('Last')).toBeTruthy();
    expect(selected()).toEqual([1]);
  });

  it('keeps a one-row box on one row and ends typing on the slide background', async () => {
    const {current} = renderEditor(song(), {grid: true});
    fireEvent.doubleClick(row(0));
    const title = drawn('새 노래');
    choose(title);
    const input = within(large()).getByRole('textbox', {name: '제목'});
    await userEvent.keyboard('{Enter}');
    expect(input).toHaveProperty('value', '새 노래');
    expect(current.slides[0]?.texts['제목']).toBe('새 노래');
    const background = title.closest('[data-theme-view]');
    if (background === null) throw new Error('Missing picture');
    if (!(background instanceof HTMLElement)) throw new Error('Not a picture');
    choose(background);
    expect(within(large()).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(large());
  });

  it('offers no fields over a read-only slide', () => {
    renderEditor(song(), {grid: true, readOnly: true});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    expect(within(large()).queryByRole('textbox')).toBeNull();
  });

  it('uses the same override for a default box in the picture and the inspector', async () => {
    const {current} = renderEditor(
      [slideOf(1, 'scripture', {texts: {본문: 'Verse'}})],
      {
        grid: true,
        source: {kind: 'bible', title: 'Bible', passage: 'John 1:1'},
      },
    );
    fireEvent.doubleClick(row(0));
    choose(drawn('John 1:1'));
    expect(within(large()).queryByRole('textbox', {name: '주소'})).toBeNull();
    await openTab('내용');
    fireEvent.doubleClick(drawn('John 1:1'));
    const address = within(large()).getByRole('textbox', {name: '주소'});
    expect(address).toHaveProperty('value', 'John 1:1');
    expect(address).toHaveProperty('selectionStart', 0);
    expect(address).toHaveProperty('selectionEnd', 8);
    expect(current.slides[0]?.texts['주소']).toBeUndefined();
    fireEvent.change(address, {target: {value: ''}});
    expect(document.activeElement).toBe(address);
    fireEvent.change(address, {target: {value: 'John 1:2'}});
    expect(current.slides[0]?.texts['주소']).toBe('John 1:2');
    await openTab('내용');
    const inspectorAddress = inspector().getByRole('textbox', {name: '주소'});
    expect(inspectorAddress).toHaveProperty('readOnly', false);
    expect(inspectorAddress).toHaveProperty('value', 'John 1:2');
    await userEvent.clear(inspectorAddress);
    expect(drawn('John 1:1')).toBeTruthy();
    await userEvent.type(inspectorAddress, 'John 1:3');
    expect(drawn('John 1:3')).toBeTruthy();
  });

  it.each(['Enter', 'A'])(
    'opens a selected address with %s and saves only typed text',
    key => {
      const {current} = renderEditor(
        [slideOf(1, 'scripture', {texts: {본문: 'Verse'}})],
        {
          grid: true,
          source: {kind: 'bible', title: 'Bible', passage: 'John 1:1'},
        },
      );
      fireEvent.doubleClick(row(0));
      choose(drawn('John 1:1'));
      const mockBubble = vi.fn();
      document.addEventListener('keydown', mockBubble, {once: true});
      expect(fireEvent.keyDown(large(), {key: 'F2', code: 'F2'})).toBe(true);
      expect(mockBubble).toHaveBeenCalledOnce();
      expect(within(large()).queryByRole('textbox')).toBeNull();
      fireEvent.keyDown(large(), {key});
      const input = within(large()).getByRole('textbox', {name: '주소'});
      expect(input).toHaveProperty('value', key === 'A' ? 'A' : 'John 1:1');
      fireEvent.keyDown(input, {key: 'Escape'});
      expect(current.slides[0]?.texts['주소']).toBe(
        key === 'A' ? 'A' : undefined,
      );
      expect(within(large()).queryByRole('textbox')).toBeNull();
    },
  );

  it('replaces the automatic hymn title in the picture and restores it from the inspector', async () => {
    const {current} = renderEditor(
      [
        slideOf(1, 'songTitle', {
          theme: SONG_THEME_IDS.dark.hymnTitle,
          hymn: {hymnal: 'new', number: 91},
        }),
      ],
      {grid: true},
    );
    fireEvent.doubleClick(row(0));
    const title = drawn('슬픈 마음 있는 사람');
    choose(title);
    fireEvent.doubleClick(title);
    const input = within(large()).getByRole('textbox', {name: '제목'});
    expect(input).toHaveProperty('selectionEnd', '슬픈 마음 있는 사람'.length);
    await userEvent.keyboard('Title');
    expect(current.slides[0]?.texts['제목']).toBe('Title');
    await openTab('내용');
    const field = inspector().getByRole('textbox', {name: '제목'});
    await userEvent.clear(field);
    expect(drawn('슬픈 마음 있는 사람')).toBeTruthy();
    await userEvent.type(field, 'New');
    expect(drawn('New')).toBeTruthy();
  });

  it('shows box formatting after selection and resets the box in its own undo step', async () => {
    const {current} = renderEditor(song(), {grid: true});
    fireEvent.doubleClick(row(2));
    choose(drawn('빛을 따라가요'));
    expect(large().querySelectorAll('[data-box-handle]')).toHaveLength(8);
    expect(current.slides[2]?.boxOverrides).toBeUndefined();
    await openTab('디자인');
    choose(drawn('빛을 따라가요'));
    const panel = inspector();
    expect(
      panel.getByRole('tab', {name: '디자인', selected: true}),
    ).toBeTruthy();
    const bold = panel.getByRole('button', {name: '굵게'});
    const color = panel.getByRole('textbox', {name: '글꼴 색'});
    const size = panel.getByRole('spinbutton', {name: '크기'});
    await userEvent.click(bold);
    await userEvent.clear(color);
    await userEvent.type(color, '#AABBCC{Enter}');
    await userEvent.clear(size);
    await userEvent.type(size, '96');
    expect(current.slides[2]?.boxOverrides?.['가사']?.size).toBeUndefined();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(panel.getByRole('radio', {name: '오른쪽 맞춤'}));
    const edited = {
      가사: {bold: false, color: '#AABBCC', size: 96, align: 'right'},
    };
    expect(current.slides[2]?.boxOverrides).toEqual(edited);
    expect(current.slides[1]?.boxOverrides).toBeUndefined();
    await userEvent.click(
      panel.getByRole('button', {name: '테마대로 되돌리기'}),
    );
    expect(current.slides[2]?.boxOverrides).toBeUndefined();
    fireEvent.keyDown(bold, {key: 'z', ctrlKey: true});
    expect(current.slides[2]?.boxOverrides).toEqual(edited);
  });

  it('saves each completed drag and resize once, and ignores a cancelled gesture', () => {
    const startingFrame = {x: 50, y: 80, w: 800, h: 150};
    const next = lyricsSlide(2, 'Next slide');
    const {current} = renderEditor(
      [
        lyricsSlide(1, 'Lyrics', {
          boxOverrides: {가사: {frame: startingFrame}},
        }),
        next,
      ],
      {grid: true},
    );
    fireEvent.doubleClick(row(0));
    const host = large();
    const text = drawn('Lyrics');
    measureCanvas(text);
    Object.assign(host, {
      hasPointerCapture: () => false,
      setPointerCapture: vi.fn(),
    });
    choose(text);
    const input = within(host).getByRole('textbox', {name: '가사'});
    const edge = host.querySelector('[data-box-edge="n"]');
    if (edge === null) throw new Error('Missing frame edge');
    const frame = () => current.slides[0]?.boxOverrides?.['가사']?.frame;
    expect(
      fireEvent.pointerDown(input, {...press, clientX: 100, clientY: 100}),
    ).toBe(true);
    fireEvent.pointerMove(input, {...press, clientX: 150, clientY: 130});
    fireEvent.pointerUp(input, {...press, clientX: 150, clientY: 130});
    expect(frame()).toEqual(startingFrame);
    expect(document.activeElement).toBe(input);

    fireEvent.pointerDown(edge, {...press, clientX: 100, clientY: 80});
    fireEvent.pointerMove(host, {...press, clientX: 130, clientY: 95});
    fireEvent.pointerMove(host, {...press, clientX: 140, clientY: 100});
    expect(frame()).toEqual(startingFrame);
    fireEvent.pointerUp(host, {...press, clientX: 140, clientY: 100});
    const moved = {...startingFrame, x: 90, y: 100};
    expect(frame()).toEqual(moved);
    expect(drawn('Lyrics').closest('[data-kind="text"]')).toHaveProperty(
      'style.left',
      '90px',
    );
    expect(current.slides[1]).toEqual(next);
    const handle = host.querySelector('[data-box-handle="se"]');
    if (handle === null) throw new Error('Missing resize handle');
    fireEvent.pointerDown(handle, {...press, clientX: 80, clientY: 80});
    fireEvent.pointerMove(host, {...press, clientX: 75, clientY: 65});
    expect(frame()).toEqual(moved);
    fireEvent.pointerUp(host, {...press, clientX: 75, clientY: 65});
    expect(frame()).toEqual({...moved, w: 795, h: 135});
    fireEvent.keyDown(host, {key: 'z', ctrlKey: true});
    expect(frame()).toEqual(moved);
    fireEvent.keyDown(host, {key: 'z', ctrlKey: true});
    expect(frame()).toEqual(startingFrame);
    fireEvent.pointerDown(edge, press);
    fireEvent.pointerMove(host, {...press, clientX: 20, clientY: 20});
    fireEvent.pointerCancel(host, press);
    fireEvent.pointerUp(host, {...press, clientX: 20, clientY: 20});
    expect(frame()).toEqual(startingFrame);
    fireEvent.keyDown(host, {key: 'ArrowLeft', shiftKey: true});
    expect(frame()).toEqual({...startingFrame, x: 40});
  });

  it('keeps arrows in the focused text field or inspector and nudges from the frame', async () => {
    const frame = {x: 50, y: 80, w: 800, h: 150};
    const {current} = renderEditor(
      [lyricsSlide(1, 'Lyrics', {boxOverrides: {가사: {frame}}})],
      {grid: true},
    );
    fireEvent.doubleClick(row(0));
    choose(drawn('Lyrics'));
    const host = large();
    measureCanvas(drawn('Lyrics'));
    await openTab('디자인');
    const format = inspector().getByRole('textbox', {name: '글꼴 색'});
    act(() => format.focus());
    fireEvent.keyDown(format, {key: 'ArrowRight', shiftKey: true});
    fireEvent.keyDown(host, {key: 'ArrowRight'});
    expect(current.slides[0]?.boxOverrides?.['가사']?.frame).toEqual(frame);

    choose(drawn('Lyrics'));
    const text = within(host).getByRole('textbox', {name: '가사'});
    expect(document.activeElement).toBe(text);
    fireEvent.keyDown(text, {key: 'ArrowRight'});
    expect(current.slides[0]?.boxOverrides?.['가사']?.frame).toEqual(frame);

    const edge = host.querySelector<HTMLElement>('[data-box-edge="n"]');
    if (edge === null) throw new Error('Missing frame edge');
    Object.assign(host, {
      hasPointerCapture: () => false,
      setPointerCapture: vi.fn(),
    });
    choose(edge);
    expect(document.activeElement).toBe(host);
    fireEvent.keyDown(host, {key: 'ArrowRight'});
    expect(current.slides[0]?.boxOverrides?.['가사']?.frame).toEqual({
      ...frame,
      x: 51,
    });
  });

  it('enters text on the first key and keeps a following backspace', async () => {
    const {current} = renderEditor([lyricsSlide(1, 'Lyrics')], {grid: true});
    fireEvent.doubleClick(row(0));
    choose(drawn('Lyrics'));
    const host = large();
    const edge = host.querySelector<HTMLElement>('[data-box-edge="n"]');
    if (edge === null) throw new Error('Missing frame edge');
    choose(edge);
    const user = userEvent.setup();
    await user.keyboard('x');
    expect(current.slides[0]?.texts['가사']).toBe('Lyricsx');
    await user.keyboard('{Backspace}');
    expect(current.slides[0]?.texts['가사']).toBe('Lyrics');
  });

  it('returns to the grid if an editor undo removes the open slide', async () => {
    renderEditor(song(), {grid: true});
    await userEvent.click(screen.getByRole('button', {name: '슬라이드 추가'}));
    fireEvent.doubleClick(row(1));
    fireEvent.keyDown(large(), {key: 'z', ctrlKey: true});
    expect(screen.queryByRole('group', {name: '슬라이드 편집'})).toBeNull();
    expect(row(1).dataset['songSlide']).toBe(slideId(2));
  });
});

it('changes nothing in a file of a newer version', async () => {
  const {current} = renderEditor(song(), {readOnly: true});
  await userEvent.type(field(2, '가사'), '!');
  act(() => surface().focus());
  await userEvent.keyboard('{Delete}{Control>}d{/Control}');
  expect(current.slides).toEqual(song());
  expect(
    screen
      .getByRole('button', {name: '슬라이드 추가'})
      .getAttribute('aria-disabled'),
  ).toBe('true');
});

it('switches the columns of a theme on and off', async () => {
  renderEditor(song());
  expect(
    within(row(1)).queryByRole('textbox', {name: '미리 보여줄 내용'}),
  ).toBeNull();
  await userEvent.click(screen.getByRole('button', {name: '열'}));
  const boxes = screen.getAllByRole('menuitemcheckbox', {
    name: '미리 보여줄 내용',
  });
  const lyrics = boxes.at(-1);
  if (lyrics === undefined) throw new Error('Missing column');
  await userEvent.click(lyrics);
  expect(field(1, '미리 보여줄 내용').placeholder).toBe(
    '새 아침을 노래해요\n함께 걸어요',
  );
  await userEvent.click(lyrics);
  expect(
    within(row(1)).queryByRole('textbox', {name: '미리 보여줄 내용'}),
  ).toBeNull();
});

describe('what fills itself', () => {
  const next = () => {
    const found = inspector().getByRole('textbox', {name: '미리 보여줄 내용'});
    if (!(found instanceof HTMLTextAreaElement)) throw new Error('No field');
    return found;
  };
  it('edits the next text directly and restores its placeholder when cleared', async () => {
    const {current} = renderEditor(song());
    await userEvent.click(row(2));
    await openTab('내용');
    expect(next().placeholder).toBe('빛을 따라가요');
    await userEvent.type(next(), '후렴으로');
    expect(current.slides[2]?.next).toBe('후렴으로');
    await userEvent.clear(next());
    expect(current.slides[2]?.next).toBeUndefined();
    expect(next().placeholder).toBe('빛을 따라가요');
  });

  it('stays open for editing while its text is emptied', async () => {
    const {current} = renderEditor(song());
    await userEvent.click(row(2));
    await openTab('내용');
    await userEvent.clear(next());
    expect(current.slides[2]?.next).toBeUndefined();
    await userEvent.type(next(), '후렴으로');
    expect(current.slides[2]?.next).toBe('후렴으로');
    fireEvent.click(row(1));
    expect(next().readOnly).toBe(false);
  });

  it('breaks its line with Enter and keeps the lines it is given', async () => {
    const {current} = renderEditor(song());
    await userEvent.click(row(2));
    await openTab('내용');
    await userEvent.clear(next());
    await userEvent.type(next(), '후렴으로{Enter}다시');
    expect(current.slides[2]?.next).toBe('후렴으로\n다시');
    expect(document.activeElement).toBe(next());
  });

  it('is only shown for one slide', async () => {
    renderEditor(song());
    await userEvent.click(row(1));
    await openTab('내용');
    fireEvent.click(row(2), {shiftKey: true});
    expect(
      inspector().queryByRole('textbox', {name: '미리 보여줄 내용'}),
    ).toBeNull();
    expect(inspector().getByRole('button', {name: '이름표'})).toBeTruthy();
  });
});

it('sets the theme of every selected slide', async () => {
  const {current} = renderEditor(song());
  await userEvent.click(row(1));
  await userEvent.keyboard('{Shift>}');
  fireEvent.click(row(2), {shiftKey: true});
  await userEvent.keyboard('{/Shift}');
  await openTab('디자인');
  await userEvent.click(inspector().getByRole('button', {name: '테마'}));
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '찬양 가사 (밝은 배경)'}),
  );
  const [title, first, second] = current.slides;
  expect(title?.theme).toBe(BUILT_IN_THEME_IDS.songTitle);
  expect(first?.theme).toBe(second?.theme);
  expect(first?.theme).not.toBe(BUILT_IN_THEME_IDS.lyrics);
});

it('gives every slide the transition of the selected one', async () => {
  const slides = song().map((slide, index) =>
    index === 1
      ? {...slide, transition: {kind: 'dissolve' as const, sec: 2}}
      : slide,
  );
  const {current} = renderEditor(slides);
  await userEvent.click(row(1));
  await openTab('전환');
  await userEvent.click(
    inspector().getByRole('button', {name: '전체 슬라이드에 적용'}),
  );
  expect(current.slides.map(slide => slide.transition)).toEqual(
    slides.map(() => ({kind: 'dissolve', sec: 2})),
  );
});

describe('the transition of a slide', () => {
  it('takes an effect with its direction, and a direction only for a moving one', async () => {
    const {current} = renderEditor(song());
    await userEvent.click(row(1));
    await openTab('전환');
    expect(
      inspector().getByRole('textbox', {name: '전환 시간'}),
    ).toHaveProperty('disabled', true);
    await userEvent.click(inspector().getByRole('button', {name: /디졸브/u}));
    expect(
      inspector().getByRole('textbox', {name: '전환 시간'}),
    ).toHaveProperty('disabled', false);
    expect(current.slides[1]?.transition).toEqual({kind: 'dissolve', sec: 0.5});
    expect(
      inspector().getByRole('button', {name: '오른쪽으로'}),
    ).toHaveProperty('disabled', true);
    await userEvent.click(inspector().getByRole('button', {name: /밀어내기/u}));
    await userEvent.click(
      inspector().getByRole('button', {name: '오른쪽으로'}),
    );
    expect(current.slides[1]?.transition).toEqual({
      kind: 'push',
      sec: 0.5,
      dir: 'right',
    });
  });

  it('takes a typed time to a hundredth, within 0.1 to 10 seconds, and nothing that is not a number', async () => {
    const slides = song().map((slide, index) =>
      index === 1
        ? {...slide, transition: {kind: 'dissolve' as const, sec: 1}}
        : slide,
    );
    const {current} = renderEditor(slides);
    await userEvent.click(row(1));
    await openTab('전환');
    const time = inspector().getByRole('textbox', {name: '전환 시간'});
    const type = async (text: string): Promise<void> => {
      await userEvent.clear(time);
      await userEvent.type(time, `${text}{Enter}`);
    };
    await type('3.456');
    expect(document.activeElement).toBe(time);
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(time).toHaveProperty('value', '1');
    await type('3.456');
    expect(current.slides[1]?.transition?.sec).toBe(3.46);
    await type('25');
    expect(current.slides[1]?.transition?.sec).toBe(10);
    await type('0');
    expect(current.slides[1]?.transition?.sec).toBe(0.1);
    await type('빠르게');
    expect(current.slides[1]?.transition?.sec).toBe(0.1);
  });

  it('shows the transitions of slides that differ as mixed, with no direction to pick', async () => {
    const slides = song().map((slide, index) =>
      index === 1
        ? {...slide, transition: {kind: 'dissolve' as const, sec: 1}}
        : index === 2
          ? {
              ...slide,
              transition: {kind: 'push' as const, sec: 1, dir: 'up' as const},
            }
          : slide,
    );
    renderEditor(slides);
    await userEvent.click(row(1));
    await userEvent.keyboard('{Shift>}');
    fireEvent.click(row(2), {shiftKey: true});
    await userEvent.keyboard('{/Shift}');
    await openTab('전환');
    const time = inspector().getByRole('textbox', {name: '전환 시간'});
    expect(time.getAttribute('placeholder')).toBe('혼합');
    expect(inspector().getByRole('button', {name: '위로'})).toHaveProperty(
      'disabled',
      true,
    );
  });
});

it('moves from a field beside the slides to them with Esc', async () => {
  renderEditor(song());
  await openTab('내용');
  await userEvent.click(inspector().getByRole('textbox', {name: '제목'}));
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(surface());
});

describe('the background of a slide', () => {
  const {warm, dawn, hymn} = fixtureMedia;

  beforeEach(() => {
    const document = itemMedia();
    useMedia.setState({
      document,
      items: document.value.items,
      missing: new Set(),
    });
  });

  function drop(index: number, id: string) {
    fireEvent.drop(row(index), {
      dataTransfer: {types: [MEDIA_DRAG_MIME], getData: () => id},
    });
  }

  it('edits only the slide background, undoes each choice and copies both to all slides', async () => {
    const items = useMedia
      .getState()
      .items.map(item =>
        item.id === dawn
          ? {...item, props: {audio: true, end: 'stop' as const}}
          : item,
      );
    useMedia.setState({items});
    const {current} = renderEditor(song());
    drop(0, dawn);
    await openTab('디자인');
    const background = {kind: 'media', media: dawn};
    const stop = inspector().getByRole('radio', {name: '정지'});
    const sound = inspector().getByRole('checkbox', {name: '소리 켜기'});
    expect(current.slides[0]?.background).toEqual(background);
    expect(
      inspector()
        .getByRole('radio', {name: '반복'})
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(sound.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(stop);
    expect(current.slides[0]?.background).toEqual({...background, loop: false});
    fireEvent.click(sound);
    const changed = {...background, loop: false, sound: true};
    expect(current.slides[0]?.background).toEqual(changed);
    key('z', {code: 'KeyZ', ctrlKey: true});
    expect(current.slides[0]?.background).toEqual({...background, loop: false});
    key('z', {code: 'KeyZ', ctrlKey: true});
    expect(current.slides[0]?.background).toEqual(background);
    fireEvent.click(stop);
    fireEvent.click(sound);
    fireEvent.click(
      inspector().getByRole('button', {name: '배경을 전체 슬라이드에 적용'}),
    );
    expect(current.slides.map(slide => slide.background)).toEqual([
      changed,
      changed,
      changed,
    ]);
    expect(useMedia.getState().items).toEqual(items);
  });

  it('hides the video rows for mixed backgrounds and a picture', async () => {
    renderEditor(song());
    drop(0, dawn);
    drop(1, warm);
    fireEvent.click(row(0));
    await openTab('디자인');
    expect(inspector().getByRole('radio', {name: '정지'})).toBeTruthy();
    fireEvent.click(row(1), {shiftKey: true});
    expect(inspector().queryByRole('radiogroup', {name: '끝나면'})).toBeNull();
    expect(inspector().queryByRole('checkbox', {name: '소리 켜기'})).toBeNull();
    fireEvent.click(row(1));
    expect(inspector().queryByRole('radiogroup', {name: '끝나면'})).toBeNull();
    expect(inspector().queryByRole('checkbox', {name: '소리 켜기'})).toBeNull();
  });

  it('disables both video rows on read-only slides', async () => {
    renderEditor(
      song().map(slide => ({
        ...slide,
        background: {kind: 'media' as const, media: dawn},
      })),
      {readOnly: true},
    );
    await openTab('디자인');
    expect(
      inspector()
        .getByRole('radio', {name: '정지'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      inspector()
        .getByRole('checkbox', {name: '소리 켜기'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  function selectionTransfer() {
    const transfer = mediaTransfer();
    writeMediaDrag(transfer, dawn, [warm, dawn]);
    return transfer;
  }

  it.each([0, 1, 3])(
    'inserts picture and video at gap %i and undoes both',
    index => {
      const original = song();
      const {current} = renderEditor(original, {
        source: {kind: 'notice', title: 'Notice'},
        grid: index === 3,
      });
      const gap = surface().querySelector(`[data-slide-gap="${index}"]`);
      if (!gap) throw new Error('Missing gap');
      const dataTransfer = selectionTransfer();
      fireEvent.dragOver(gap, {dataTransfer});
      expect(gap.hasAttribute('data-slide-drop')).toBe(true);
      fireEvent.drop(gap, {dataTransfer});
      expect(gap.hasAttribute('data-slide-drop')).toBe(false);
      expect(
        current.slides.slice(index, index + 2).map(slide => slide.background),
      ).toEqual([
        {kind: 'media', media: warm},
        {kind: 'media', media: dawn},
      ]);
      expect(current.slides.filter(slide => !slide.background)).toEqual(
        original,
      );
      key('z', {code: 'KeyZ', ctrlKey: true});
      expect(current.slides).toEqual(original);
    },
  );

  it('names a missing file and inserts the rest into an empty deck', () => {
    const report = vi.fn();
    const {current} = renderEditor([], {
      source: {kind: 'blank', title: 'Blank'},
      grid: true,
      report,
    });
    useMedia.setState({missing: new Set([warm])});
    const viewport = screen.getByRole('group', {name: '슬라이드'});
    const dataTransfer = selectionTransfer();
    fireEvent.dragOver(viewport, {dataTransfer});
    expect(viewport.querySelector('[data-slide-drop]')).not.toBeNull();
    fireEvent.drop(viewport, {dataTransfer});
    expect(current.slides).toHaveLength(1);
    expect(current.slides[0]?.background).toEqual({kind: 'media', media: dawn});
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({meta: ['따뜻한 빛']}),
    );
  });

  it('keeps a multi-file drop on the slide to the grabbed background alone', () => {
    const {current} = renderEditor(song(), {
      source: {kind: 'notice', title: 'Notice'},
    });
    fireEvent.drop(row(1), {dataTransfer: selectionTransfer()});
    expect(current.slides.map(slide => slide.background)).toEqual([
      undefined,
      {kind: 'media', media: dawn},
      undefined,
    ]);
  });

  it('refuses the gap of a song', () => {
    const {current} = renderEditor(song());
    const dataTransfer = selectionTransfer();
    const gap = screen.getByRole('button', {name: '슬라이드 2 앞에 삽입'});
    fireEvent.dragOver(gap, {dataTransfer});
    expect(dataTransfer.dropEffect).toBe('none');
    fireEvent.drop(gap, {dataTransfer});
    expect(current.slides).toEqual(song());
  });

  it('refuses an audio-only drag into a blank item', () => {
    const report = vi.fn();
    const {current} = renderEditor([], {
      source: {kind: 'blank', title: 'Blank'},
      report,
    });
    const dataTransfer = mediaTransfer();
    writeMediaDrag(dataTransfer, hymn);
    writeVisualDrag(dataTransfer, 0, {kind: 'audio'});
    const viewport = screen.getByRole('group', {name: '슬라이드'});
    fireEvent.dragEnter(viewport, {dataTransfer});
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({title: '오디오를 배경으로 사용할 수 없습니다.'}),
    );
    expect(fireEvent.dragOver(viewport, {dataTransfer})).toBe(true);
    expect(dataTransfer.dropEffect).toBe('none');
    fireEvent.drop(viewport, {dataTransfer});
    expect(current.slides).toEqual([]);
  });

  it('is a media file dropped on it', () => {
    const {current} = renderEditor(song());
    drop(1, warm);
    expect(current.slides.map(slide => slide.background)).toEqual([
      undefined,
      {kind: 'media', media: warm},
      undefined,
    ]);
  });

  it('is the dropped file for the whole selection, when one of it is meant', () => {
    const {current} = renderEditor(song());
    act(() => surface().focus());
    key('ArrowDown', {shiftKey: true});
    drop(1, dawn);
    expect(current.slides.map(slide => slide.background?.kind)).toEqual([
      'media',
      'media',
      undefined,
    ]);
  });

  it('is no audio, and no file that is gone', () => {
    const report = vi.fn();
    const {current} = renderEditor(song(), {report});
    drop(1, hymn);
    useMedia.setState({missing: new Set([warm])});
    drop(1, warm);
    expect(report).toHaveBeenCalledTimes(2);
    expect(current.slides).toEqual(song());
  });

  it('keeps drawing a slide whose background file is missing, marked with the path', () => {
    const slides = song().map((slide, index) =>
      index === 1
        ? {...slide, background: {kind: 'media' as const, media: warm}}
        : slide,
    );
    useMedia.setState({missing: new Set([warm])});
    renderEditor(slides);
    const marked = row(1).querySelector('[title^="파일을 찾을 수 없습니다: "]');
    expect(marked?.getAttribute('title')).toContain(
      useMedia.getState().items.find(item => item.id === warm)?.file,
    );
    expect(
      row(2).querySelector('[title^="파일을 찾을 수 없습니다: "]'),
    ).toBeNull();
    expect(row(1).querySelector('[data-state~="warning"]')).not.toBeNull();
    expect(row(2).querySelector('[data-state~="warning"]')).toBeNull();
  });

  it('draws the background of a song being imported, lent to the previews, without the missing mark', () => {
    const lent = lendPreviewImage(
      new Blob(['<svg/>'], {type: 'image/svg+xml'}),
    );
    if (lent === null) throw new Error('No lent preview image');
    try {
      renderEditor(
        song().map((slide, index) =>
          index === 1
            ? {...slide, background: {kind: 'media' as const, media: lent.id}}
            : slide,
        ),
      );
      expect(
        row(1).querySelector('[title^="파일을 찾을 수 없습니다: "]'),
      ).toBeNull();
      expect(row(1).querySelector('[data-state~="warning"]')).toBeNull();
    } finally {
      lent.release();
    }
  });

  it('warns beside the background select when the chosen background file is missing, naming it', async () => {
    useMedia.setState({missing: new Set([warm])});
    renderEditor(
      song().map((slide, index) =>
        index === 0
          ? {...slide, background: {kind: 'media' as const, media: warm}}
          : slide,
      ),
    );
    await openTab('디자인');
    expect(
      inspector().getByRole('img', {
        name: '‘따뜻한 빛’ 배경 파일을 찾을 수 없습니다.',
      }),
    ).toBeTruthy();
    expect(
      inspector().getByRole('button', {name: '배경'}).querySelector('img'),
    ).toBeNull();
  });

  it('is chosen at the right, and taken away again', async () => {
    const {current} = renderEditor(song());
    await openTab('디자인');
    const choose = async (name: string) => {
      await userEvent.click(inspector().getByRole('button', {name: '배경'}));
      fireEvent.change(screen.getByRole('combobox'), {target: {value: name}});
      fireEvent.click(screen.getByRole('option', {name}));
    };
    await choose('따뜻한 빛');
    expect(current.slides[0]?.background).toEqual({kind: 'media', media: warm});
    await choose('없음');
    expect(current.slides[0]?.background).toEqual({kind: 'none'});
    await choose('테마 배경');
    expect(current.slides[0]?.background).toBeUndefined();
  });

  it('is placed only after its place is opened, and put back by locking it', async () => {
    const {current} = renderEditor(
      song().map(slide => ({
        ...slide,
        background: {kind: 'media' as const, media: warm},
      })),
    );
    await openTab('디자인');
    const place = within(inspector().getByRole('group', {name: /^배경 위치/u}));
    const size = place.getByRole('spinbutton', {name: '크기'});
    expect(size.hasAttribute('readonly')).toBe(true);
    await userEvent.click(place.getByRole('button', {name: '편집'}));
    await userEvent.clear(size);
    await userEvent.type(size, '150{Enter}');
    expect(current.slides[0]?.background).toEqual({
      kind: 'media',
      media: warm,
      area: {x: 0, y: 0, scale: 1.5},
    });
    await userEvent.click(place.getByRole('button', {name: '기본값으로'}));
    expect(current.slides[0]?.background).toEqual({kind: 'media', media: warm});
  });

  it('is given to every slide', async () => {
    const {current} = renderEditor(
      song().map((slide, index) =>
        index === 0
          ? {...slide, background: {kind: 'media' as const, media: warm}}
          : slide,
      ),
    );
    await openTab('디자인');
    await userEvent.click(
      inspector().getByRole('button', {name: '배경을 전체 슬라이드에 적용'}),
    );
    expect(
      current.slides.every(slide => slide.background?.kind === 'media'),
    ).toBe(true);
  });
});

describe('the title slide of a hymn', () => {
  const hymn = () => [
    slideOf(1, 'songTitle', {theme: SONG_THEME_IDS.dark.hymnTitle}),
    ...song().slice(1),
  ];

  it('is told by its hymnal and its number', async () => {
    const {current} = renderEditor(hymn());
    await userEvent.click(row(0));
    await openTab('내용');
    const group = within(inspector().getByRole('group', {name: '찬송가'}));
    expect(group.queryByRole('spinbutton', {name: '장 번호'})).toBeNull();
    await userEvent.click(group.getByRole('radio', {name: '새찬송가'}));
    const number = group.getByRole('spinbutton', {name: '장 번호'});
    await userEvent.clear(number);
    await userEvent.type(number, '91{Enter}');
    expect(current.slides[0]?.hymn).toEqual({hymnal: 'new', number: 91});
    const own = (name: string): HTMLInputElement =>
      inspector().getByRole<HTMLInputElement>('textbox', {name});
    expect(own('찬송가').placeholder).toBe('새찬송가 91장');
    expect(own('제목').placeholder).toBe('슬픈 마음 있는 사람');
    expect(within(row(0)).getByRole('textbox', {name: '제목'})).toHaveProperty(
      'placeholder',
      '슬픈 마음 있는 사람',
    );
    expect(within(row(0)).queryByRole('textbox', {name: '부제'})).toBeNull();
    await userEvent.clear(number);
    await userEvent.type(number, '600{Enter}');
    await userEvent.click(group.getByRole('radio', {name: '통일찬송가'}));
    expect(current.slides[0]?.hymn).toEqual({hymnal: 'unified', number: 558});
  });

  it('keeps the hymn group off a lyrics slide', async () => {
    renderEditor(song());
    await userEvent.click(row(1));
    await openTab('내용');
    expect(inspector().queryByRole('group', {name: '찬송가'})).toBeNull();
  });
});

describe('the (계속) of a Bible slide', () => {
  const split = () => [
    slideOf(1, 'scripture', {
      texts: {본문: '앞 조각'},
      verse: verseOf(1),
      continued: true,
    }),
    slideOf(2, 'scripture', {texts: {본문: '뒤 조각'}, verse: verseOf(1)}),
  ];
  const continued = () =>
    inspector().getByRole('checkbox', {name: '끝에 (계속) 붙이기'});

  it('shows whether a part ends with (계속) and turns it off and on for that slide only', async () => {
    const {current} = renderEditor(split());
    await userEvent.click(row(0));
    await openTab('내용');
    expect(continued().getAttribute('aria-checked')).toBe('true');
    await userEvent.click(continued());
    expect(current.slides[0]).not.toHaveProperty('continued');
    expect(current.slides.map(slide => slide.verse)).toEqual([
      verseOf(1),
      verseOf(1),
    ]);
    await userEvent.click(continued());
    expect(current.slides[0]?.continued).toBe(true);
    await userEvent.click(row(1));
    expect(continued().getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the (계속) when the text of the part is changed', async () => {
    const {current} = renderEditor(split());
    await userEvent.click(row(0));
    await openTab('내용');
    const text = inspector().getByRole('textbox', {name: '본문'});
    await userEvent.type(text, ' 더');
    expect(current.slides[0]?.texts['본문']).toBe('앞 조각 더');
    expect(current.slides[0]?.continued).toBe(true);
  });

  it('is not shown on a slide that holds no verse', async () => {
    renderEditor(song());
    await userEvent.click(row(0));
    await openTab('내용');
    expect(
      inspector().queryByRole('checkbox', {name: '끝에 (계속) 붙이기'}),
    ).toBeNull();
  });
});

describe('showing the next slide', () => {
  const passage = () =>
    [1, 2].map(verse =>
      slideOf(verse, 'scripture', {
        texts: {본문: `본문 ${verse}`},
        verse: verseOf(verse),
      }),
    );
  const hide = () =>
    inspector().getByRole('checkbox', {name: '다음 슬라이드 내용 숨기기'});

  it('is off until the operator hides the next slide', async () => {
    const {current} = renderEditor(passage());
    await userEvent.click(row(1));
    await openTab('내용');
    expect(hide().getAttribute('aria-checked')).toBe('false');
    await userEvent.click(hide());
    expect(current.slides[1]?.hideNext).toBe(true);
    await userEvent.click(hide());
    expect(current.slides[1]).not.toHaveProperty('hideNext');
  });

  it('is said on the slide that does not show', async () => {
    renderEditor(passage());
    await userEvent.click(row(1));
    await openTab('내용');
    const note = /앞 슬라이드에서 이 내용을 숨기도록/u;
    expect(inspector().queryByText(note)).toBeNull();
    await userEvent.click(row(0));
    await userEvent.click(hide());
    await userEvent.click(row(1));
    expect(inspector().getByText(note)).toBeTruthy();
  });
});

describe.each([false, true])('PowerPoint keys with grid=%s', grid => {
  it('moves by slide order, keeps the chosen slide and undoes each move once', () => {
    const {current} = renderEditor(song(), {grid});
    const order = () => current.slides.map(slide => slide.id);
    const original = order();
    const move = (code: string, shiftKey = false) =>
      key(code, {code, ctrlKey: true, shiftKey});
    move('ArrowDown');
    expect(order()).toEqual([original[1], original[0], original[2]]);
    expect(selected()).toEqual([1]);
    move('ArrowUp');
    expect(order()).toEqual(original);
    move('ArrowDown', true);
    expect(selected()).toEqual([2]);
    expect(order()).toEqual([original[1], original[2], original[0]]);
    move('ArrowUp', true);
    expect(order()).toEqual(original);
    key('z', {code: 'KeyZ', ctrlKey: true});
    expect(order()).toEqual([original[1], original[2], original[0]]);
  });

  it('selects all and duplicates the selection', () => {
    const {current} = renderEditor(song(), {grid});
    key('a', {code: 'KeyA', ctrlKey: true});
    expect(selected()).toEqual([0, 1, 2]);
    key('D', {code: 'KeyD', ctrlKey: true, shiftKey: true});
    expect(current.slides).toHaveLength(6);
  });
});

it('leaves list editing keys with the text field', () => {
  const {current} = renderEditor(song());
  const input = field(0, '제목');
  caretAt(input, 1);
  const before = current.slides;
  for (const [code, shiftKey] of [
    ['ArrowUp', false],
    ['ArrowDown', false],
    ['ArrowUp', true],
    ['ArrowDown', true],
    ['KeyD', true],
    ['KeyA', false],
    ['KeyX', false],
  ] as const) {
    const event = {
      code,
      key:
        code === 'KeyD'
          ? 'D'
          : code === 'KeyA'
            ? 'a'
            : code === 'KeyX'
              ? 'x'
              : code,
      ctrlKey: true,
      shiftKey,
    };
    expect(fireEvent.keyDown(input, event)).toBe(true);
    expect(current.slides).toBe(before);
    expect(selected()).toEqual([0]);
  }
});
