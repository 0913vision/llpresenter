import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';
import {
  headerId,
  firstId,
  lastId,
  emptySectionId,
  secondHeaderId,
  songId,
  setup,
  transfer,
} from '@fixtures/renderer/features/service/order/serviceOrderEditingFixtures';
import {useShow} from '@renderer/session/show/showStore';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('service panel editing', () => {
  it.each([{key: 'ContextMenu'}, {key: 'F10', shiftKey: true}])(
    'marks the focused order row when $key opens its menu',
    keys => {
      setup();
      const row = screen.getByRole('option', {name: '첫 곡'});
      row.focus();
      fireEvent.keyDown(row, keys);
      expect(
        screen.getByRole('menu', {name: '예배 순서 항목 메뉴'}),
      ).toBeDefined();
      expect(row.hasAttribute('data-menu-target')).toBe(true);
      fireEvent.keyDown(screen.getByRole('menu'), {key: 'Escape'});
      expect(row.hasAttribute('data-menu-target')).toBe(false);
    },
  );

  it('hands focus from a selected section context menu to its rename field', async () => {
    const {api} = setup('prep');
    const user = userEvent.setup();
    const section = screen.getByRole('option', {name: '제목'});
    await user.click(section);
    section.focus();
    expect(document.activeElement).toBe(section);
    const contextTarget = section;
    fireEvent.contextMenu(contextTarget);
    expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
    await user.click(
      await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
    );
    const field = await screen.findByRole('textbox', {name: '제목 이름'});
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.clear(field);
    await user.type(field, '바뀐 구역{Enter}');
    await screen.findByRole('option', {name: '바뀐 구역'});
    expect(api.content.edit).toHaveBeenCalledTimes(1);
  });

  it('selects a dropped song added below an empty section', async () => {
    const {ids, send} = setup('prep', false, {emptySection: true});
    const target = screen.getByRole('option', {name: '빈 구역'});
    fireEvent.click(target);
    expect(useShow.getState().openItemId).toBe(emptySectionId);
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 200, 40),
    );
    const dataTransfer = transfer(JSON.stringify({kind: 'song', songId}));
    fireEvent.dragOver(target, {dataTransfer, clientY: 130});
    const drop = new MouseEvent('drop', {bubbles: true, clientY: 130});
    Object.defineProperty(drop, 'dataTransfer', {value: dataTransfer});
    fireEvent(target, drop);
    await waitFor(() => expect(ids()).toHaveLength(5));
    expect(ids().slice(0, 4)).toEqual([
      headerId,
      firstId,
      lastId,
      emptySectionId,
    ]);
    await waitFor(() => expect(useShow.getState().openItemId).toBe(ids()[4]));
    expect(send).not.toHaveBeenCalled();
  });

  it('ignores a delayed song read after another item menu opens', async () => {
    const {api} = setup();
    const document = await api.songs.get(songId);
    let finish: (value: typeof document) => void = () => undefined;
    const read = vi.spyOn(api.songs, 'get').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    fireEvent.contextMenu(screen.getByRole('option', {name: '첫 곡'}));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    fireEvent.contextMenu(screen.getByRole('option', {name: '다음 곡'}));
    const parent = await screen.findByRole('menuitem', {
      name: '라이브러리에 저장…',
    });
    await waitFor(() =>
      expect(parent.getAttribute('aria-disabled')).not.toBe('true'),
    );
    await act(async () => {
      finish(document);
    });
    expect(parent.getAttribute('aria-disabled')).not.toBe('true');
    expect(
      screen.getByRole('menuitem', {name: '라이브러리에서 다시 불러오기'}),
    ).toBeDefined();
  });

  it('keeps edit history when the list remounts for another workspace', async () => {
    const {view, ids, list} = setup();
    fireEvent.contextMenu(screen.getByRole('option', {name: '첫 곡'}));
    await userEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
    await waitFor(() => expect(ids()).toEqual([headerId, lastId]));
    view.unmount();
    render(<ServiceOrderList workspace="prep" />);
    fireEvent.keyDown(list(), {key: 'z', code: 'KeyZ', ctrlKey: true});
    await screen.findByRole('option', {name: '첫 곡'});
  });

  it('reorders songs and headers, using the list tail to append', async () => {
    const {api, send, list, ids} = setup('prep');
    const dataTransfer = transfer();
    fireEvent.dragStart(screen.getByRole('option', {name: '다음 곡'}), {
      dataTransfer,
    });
    fireEvent.dragOver(screen.getByText('제목'), {dataTransfer});
    expect(dataTransfer.dropEffect).toBe('move');
    fireEvent.drop(screen.getByText('제목'), {dataTransfer});
    await waitFor(() => expect(ids()).toEqual([lastId, headerId, firstId]));
    fireEvent.dragStart(screen.getByText('제목'), {dataTransfer});
    fireEvent.drop(list(), {dataTransfer});
    await waitFor(() => expect(ids()).toEqual([lastId, headerId, firstId]));
    expect(api.content.edit).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('moves the focused item one place with Alt arrows and leaves sections and ends alone', async () => {
    const {api, ids} = setup('prep');
    const next = screen.getByRole('option', {name: '다음 곡'});
    next.focus();
    fireEvent.keyDown(next, {key: 'ArrowUp', code: 'ArrowUp', altKey: true});
    await waitFor(() => expect(ids()).toEqual([headerId, lastId, firstId]));
    expect(api.content.edit).toHaveBeenCalledTimes(1);

    const header = screen.getByRole('option', {name: '제목'});
    header.focus();
    fireEvent.keyDown(header, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      altKey: true,
    });
    const bottom = screen.getByRole('option', {name: '첫 곡'});
    bottom.focus();
    fireEvent.keyDown(bottom, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      altKey: true,
    });
    fireEvent.keyDown(bottom, {key: 'ArrowDown', code: 'ArrowDown'});

    expect(ids()).toEqual([headerId, lastId, firstId]);
    expect(api.content.edit).toHaveBeenCalledTimes(1);
  });

  it('keeps focus on a moved item that crosses a section, so it can move again', async () => {
    const {ids} = setup('prep', false, {secondSection: true});
    const last = screen.getByRole('option', {name: '다음 곡'});
    last.focus();
    fireEvent.keyDown(last, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      altKey: true,
    });
    await waitFor(() =>
      expect(ids()).toEqual([headerId, firstId, secondHeaderId, lastId]),
    );

    const moved = screen.getByRole('option', {name: '다음 곡'});
    await waitFor(() => expect(document.activeElement).toBe(moved));
    fireEvent.keyDown(moved, {key: 'ArrowUp', code: 'ArrowUp', altKey: true});
    await waitFor(() =>
      expect(ids()).toEqual([headerId, firstId, lastId, secondHeaderId]),
    );
  });

  it('keeps focus on the first item of a list without a section when it moves', async () => {
    const {ids} = setup('prep', false, {unheaded: true});
    const first = screen.getByRole('option', {name: '첫 곡'});
    first.focus();
    fireEvent.keyDown(first, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      altKey: true,
    });
    await waitFor(() => expect(ids()).toEqual([lastId, firstId]));

    const moved = screen.getByRole('option', {name: '첫 곡'});
    await waitFor(() => expect(document.activeElement).toBe(moved));
  });

  it('leaves focus alone when the operator went to another field before a delayed move landed', async () => {
    const {api, ids} = setup('prep', false, {secondSection: true});
    const original = vi.mocked(api.content.edit).getMockImplementation();
    if (original === undefined) throw new Error('Missing edit');
    let land: () => void = () => undefined;
    vi.mocked(api.content.edit).mockImplementationOnce(
      command =>
        new Promise(resolve => {
          land = () => resolve(original(command));
        }),
    );
    const last = screen.getByRole('option', {name: '다음 곡'});
    last.focus();
    fireEvent.keyDown(last, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      altKey: true,
    });
    const field = document.createElement('input');
    document.body.append(field);
    cleanups.push(() => field.remove());
    field.focus();
    await waitFor(() => expect(api.content.edit).toHaveBeenCalledOnce());

    act(() => land());

    await waitFor(() =>
      expect(ids()).toEqual([headerId, firstId, secondHeaderId, lastId]),
    );
    expect(document.activeElement).toBe(field);
  });

  it('does not offer the dragged item its own insertion gap', () => {
    const {api} = setup('prep');
    const row = screen.getByRole('option', {name: '첫 곡'});
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 200, 40),
    );
    const dataTransfer = transfer();
    fireEvent.dragStart(row, {dataTransfer});
    for (const clientY of [105, 135]) {
      const over = new MouseEvent('dragover', {
        bubbles: true,
        cancelable: true,
        clientY,
      });
      Object.defineProperty(over, 'dataTransfer', {value: dataTransfer});
      fireEvent(row, over);
      expect(document.querySelector('[class*="_insert_"]')).toBeNull();
    }
    const drop = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientY: 135,
    });
    Object.defineProperty(drop, 'dataTransfer', {value: dataTransfer});
    fireEvent(row, drop);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it('drops above the first row from the list top padding', async () => {
    const {list, ids} = setup('prep');
    const header = screen.getByRole('option', {name: '제목'});
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 4, 200, 30),
    );
    for (const [index, row] of screen.getAllByRole('option').entries()) {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 34 + index * 30, 200, 30),
      );
    }
    const dataTransfer = transfer();
    fireEvent.dragStart(screen.getByRole('option', {name: '다음 곡'}), {
      dataTransfer,
    });
    const event = new Event('drop', {bubbles: true, cancelable: true});
    Object.defineProperties(event, {
      dataTransfer: {value: dataTransfer},
      clientY: {value: 2},
    });
    fireEvent(list(), event);
    await waitFor(() => expect(ids()).toEqual([lastId, headerId, firstId]));
  });

  it('selects the drag source and ignores its release click without output', () => {
    const {send} = setup('prep');
    const row = screen.getByRole('option', {name: '다음 곡'});
    fireEvent.dragStart(row, {dataTransfer: transfer()});
    fireEvent.dragEnd(row);
    fireEvent.click(row, {detail: 1});
    expect(useShow.getState().openItemId).toBe(lastId);
    expect(send).not.toHaveBeenCalled();
    fireEvent.pointerDown(row);
    fireEvent.click(row, {detail: 1});
    expect(useShow.getState().openItemId).toBe(lastId);
  });

  it('does not rename a dragged header on a release double click', () => {
    setup('prep');
    const header = screen.getByText('제목');
    fireEvent.dragStart(header, {dataTransfer: transfer()});
    fireEvent.dragEnd(header);
    fireEvent.doubleClick(header, {detail: 2});
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.pointerDown(header);
    fireEvent.doubleClick(header, {detail: 2});
    expect(screen.getByRole('textbox', {name: '제목 이름'})).toBeDefined();
  });
});

it.each([
  {
    code: 'ArrowUp',
    shiftKey: false,
    expected: [headerId, lastId, firstId, secondHeaderId],
  },
  {
    code: 'ArrowDown',
    shiftKey: false,
    expected: [headerId, firstId, secondHeaderId, lastId],
  },
  {
    code: 'ArrowUp',
    shiftKey: true,
    expected: [lastId, headerId, firstId, secondHeaderId],
  },
  {
    code: 'ArrowDown',
    shiftKey: true,
    expected: [headerId, firstId, secondHeaderId, lastId],
  },
])(
  'moves a preparation item with $code and shift=$shiftKey in one edit',
  async ({code, shiftKey, expected}) => {
    const {ids, api} = setup('prep', false, {secondSection: true});
    const row = screen.getByRole('option', {name: '다음 곡'});
    row.focus();
    fireEvent.keyDown(row, {key: code, code, ctrlKey: true, shiftKey});
    await waitFor(() => expect(ids()).toEqual(expected));
    expect(api.content.edit).toHaveBeenCalledTimes(1);
    const moved = screen.getByRole('option', {name: '다음 곡'});
    expect(moved.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(moved, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() =>
      expect(ids()).toEqual([headerId, firstId, lastId, secondHeaderId]),
    );
  },
);

it('selects items but skips section headers with Ctrl A in preparation', () => {
  setup('prep');
  fireEvent.keyDown(screen.getByRole('option', {name: '첫 곡'}), {
    key: 'a',
    code: 'KeyA',
    ctrlKey: true,
  });
  expect(screen.getAllByRole('option', {selected: true})).toHaveLength(2);
  expect(
    screen.getByRole('option', {name: '제목'}).getAttribute('aria-selected'),
  ).not.toBe('true');
});
