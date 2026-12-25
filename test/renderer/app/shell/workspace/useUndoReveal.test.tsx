import {
  act,
  fireEvent,
  renderHook,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {itemId} from '@fixtures/renderer/session/openServiceFixture';
import {lyricsSlide} from '@fixtures/core/slides';
import {
  setup,
  songId,
  transfer,
  lastId,
  secondHeaderId,
} from '@fixtures/renderer/features/service/order/serviceOrderEditingFixtures';
import {closePrepEditor, usePrepTarget} from '@renderer/session/prepTarget';
import {useShow} from '@renderer/session/show/showStore';
import {afterEach, expect, it, vi} from 'vitest';
import {useUndoReveal} from '@renderer/app/shell/workspace/useUndoReveal';
import {usePrepLibraryChoice} from '@renderer/session/prepLibraryChoice';
import {
  undoTimeline,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';

const SONG = '00000000-0000-4000-8000-000000000301';
const owners: UndoOwner[] = [];

afterEach(() => {
  closePrepEditor();
  for (const owner of owners.splice(0)) undoTimeline.forget(owner);
  undoTimeline.showTab('prep');
});

function songs(count: number) {
  return Array.from({length: count}, (_, index) => ({
    id: itemId(index + 1),
    kind: 'song' as const,
    name: String(index),
    song: songId,
    slides: [lyricsSlide(index + 1, 'Text')],
  }));
}

it('keeps the chosen order row focused through Delete, Ctrl Z and Ctrl Y in prep', async () => {
  const {list, ids, send} = setup('prep', false, {order: songs(6)});
  renderHook(() => useUndoReveal(undefined, 'prep'));
  const user = userEvent.setup();
  const original = ids();
  const remaining = original.filter((_, index) => index !== 2);
  const third = within(list()).getAllByRole('option')[2];
  if (!third) throw new Error('Missing third row');
  await user.click(third);
  for (const [keys, expected] of [
    ['{Delete}', remaining],
    ['{Control>}z{/Control}', original],
    ['{Control>}y{/Control}', remaining],
  ] as const) {
    await user.keyboard(keys);
    await waitFor(() => {
      expect(ids()).toEqual(expected);
      expect(undoTimeline.get().busy).toBe(false);
      expect(usePrepTarget.getState().target).toBeNull();
      const row = within(list()).getAllByRole('option')[2];
      expect(row?.dataset['value']).toBe(expected[2]);
      expect(row?.getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(row);
    });
  }
  expect(send).not.toHaveBeenCalled();
});

it.each([2, 5])(
  'focuses the restored row and then its replacement with delayed rows at index %i',
  async index => {
    const {list, ids, publish} = setup('prep', false, {
      order: songs(6),
      deferRows: true,
    });
    renderHook(() => useUndoReveal(undefined, 'prep'));
    const user = userEvent.setup();
    const original = ids();
    const remaining = original.filter((_, at) => at !== index);
    const replacement = remaining[Math.min(index, remaining.length - 1)];
    const row = within(list()).getAllByRole('option')[index];
    if (!row) throw new Error('Missing row');
    await user.click(row);
    await user.keyboard('{Delete}');
    await waitFor(() => expect(ids()).toEqual(remaining));
    act(publish);
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => {
      expect(ids()).toEqual(original);
      expect(undoTimeline.get().busy).toBe(false);
      expect(useShow.getState().openItemId).toBe(original[index]);
    });
    act(publish);
    await waitFor(() => {
      const selected = within(list()).getByRole('option', {selected: true});
      expect(selected.dataset['value']).toBe(original[index]);
      expect(document.activeElement).toBe(selected);
    });
    await user.keyboard('{Control>}y{/Control}');
    await waitFor(() => {
      expect(ids()).toEqual(remaining);
      expect(undoTimeline.get().busy).toBe(false);
    });
    act(publish);
    await waitFor(() => {
      const selected = within(list()).getByRole('option', {selected: true});
      expect(selected.dataset['value']).toBe(replacement);
      expect(document.activeElement).toBe(selected);
    });
  },
);

it('selects both dragged rows after undoing a move past one neighbor', async () => {
  const {list, ids} = setup('prep', false, {order: songs(3)});
  renderHook(() => useUndoReveal(undefined, 'prep'));
  const user = userEvent.setup();
  const original = ids();
  const [first, second] = within(list()).getAllByRole('option');
  if (!first || !second) throw new Error('Missing rows');
  await user.click(first);
  fireEvent.click(second, {shiftKey: true});
  second.focus();
  const dataTransfer = transfer();
  fireEvent.dragStart(second, {dataTransfer});
  fireEvent.drop(list(), {dataTransfer});
  await waitFor(() => {
    expect(ids()).toEqual([original[2], ...original.slice(0, 2)]);
    const moved = within(list())
      .getAllByRole('option', {selected: true})
      .at(-1);
    expect(moved?.dataset['value']).toBe(original[1]);
    expect(document.activeElement).toBe(moved);
  });
  for (const [key, expected] of [
    ['z', original],
    ['y', [original[2], ...original.slice(0, 2)]],
  ] as const) {
    await user.keyboard(`{Control>}${key}{/Control}`);
    await waitFor(() => {
      expect(ids()).toEqual(expected);
      expect(undoTimeline.get().busy).toBe(false);
      expect(usePrepTarget.getState().target).toBeNull();
      const selected = within(list()).getAllByRole('option', {selected: true});
      expect(selected.map(row => row.dataset['value'])).toEqual(
        original.slice(0, 2),
      );
      expect(document.activeElement).toBe(selected.at(-1));
    });
  }
});

it('returns to the copied row before a section when undoing paste', async () => {
  const {list, ids} = setup('prep', false, {secondSection: true});
  renderHook(() => useUndoReveal(undefined, 'prep'));
  const user = userEvent.setup();
  const original = ids();
  const copied = within(list()).getByRole('option', {name: '다음 곡'});
  await user.click(copied);
  await user.keyboard('{Control>}c{/Control}{Control>}v{/Control}');
  await waitFor(() => {
    expect(ids()).toHaveLength(original.length + 1);
    expect(document.activeElement?.getAttribute('data-value')).toBe(ids()[3]);
  });
  await user.keyboard('{Control>}z{/Control}');
  await waitFor(() => {
    expect(ids()).toEqual(original);
    expect(undoTimeline.get().busy).toBe(false);
    expect(usePrepTarget.getState().target).toBeNull();
    expect(within(list()).getByRole('option', {selected: true})).toBe(copied);
    expect(document.activeElement).toBe(copied);
  });
  await user.keyboard('{Control>}d{/Control}');
  await waitFor(() => expect(ids()).toHaveLength(original.length + 1));
  expect(ids()[2]).toBe(lastId);
  expect(ids()[4]).toBe(secondHeaderId);
});

/** A deleted song's history, made on the tab on screen. */
function songDeletion(): UndoOwner {
  const owner: UndoOwner = {
    replay: () => Promise.resolve(true),
    place: () => ({kind: 'song', songId: SONG}),
  };
  owners.push(owner);
  undoTimeline.record(owner);
  return owner;
}

it('chooses a song deleted in 준비 in 준비 again, without going to 라이브러리', async () => {
  const showSong = vi.fn();
  undoTimeline.showTab('prep');
  renderHook(() => useUndoReveal(showSong, 'prep'));
  const before = usePrepLibraryChoice.getState().turn;
  songDeletion();
  await act(() => undoTimeline.replay('undo', vi.fn()));
  expect(showSong).not.toHaveBeenCalled();
  expect(usePrepLibraryChoice.getState()).toMatchObject({
    songId: SONG,
    turn: before + 1,
  });
});

it('opens a song deleted in 라이브러리 again there', async () => {
  const showSong = vi.fn();
  undoTimeline.showTab('library');
  renderHook(() => useUndoReveal(showSong, 'library'));
  const before = usePrepLibraryChoice.getState().turn;
  songDeletion();
  await act(() => undoTimeline.replay('undo', vi.fn()));
  expect(showSong).toHaveBeenCalledWith(SONG);
  expect(usePrepLibraryChoice.getState().turn).toBe(before);
});
