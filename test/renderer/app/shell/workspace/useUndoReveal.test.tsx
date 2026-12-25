import {openedLiturgy, openedNotices} from '@core/slides';
import {slideMaking} from '@renderer/platform/documents/themes';
import {usePaletteInsert} from '@renderer/features/service/items/usePaletteInsert';
import {insertSelectedSong} from '@renderer/session/service/insertIntoOrder';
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
  firstId,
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
    });
    act(publish);
    await waitFor(() => {
      const selected = within(list()).getByRole('option', {selected: true});
      expect(useShow.getState().openItemId).toBe(original[index]);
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

it.each([
  {operation: 'duplicate', deferRows: false},
  {operation: 'duplicate', deferRows: true},
  {operation: 'paste', deferRows: false},
  {operation: 'paste', deferRows: true},
  {operation: 'palette', deferRows: false},
  {operation: 'library', deferRows: false},
])(
  'restores the original row after $operation with delayed rows=$deferRows',
  async ({operation, deferRows}) => {
    const making = slideMaking();
    const creed = openedLiturgy(making, 'creed');
    const prayer = openedLiturgy(making, 'prayer');
    const notice = openedNotices(making);
    const header = {
      kind: 'header' as const,
      id: secondHeaderId,
      name: '새 구역',
    };
    const {list, ids, api, publish, send} = setup('prep', false, {
      order: [creed, prayer, notice, header],
      deferRows,
    });
    const {result: palette} = renderHook(() => usePaletteInsert(vi.fn()));
    renderHook(() => useUndoReveal(undefined, 'prep'));
    const user = userEvent.setup();
    const original = ids();
    const source = operation === 'duplicate' ? creed.id : notice.id;
    const neighbour = operation === 'duplicate' ? prayer.id : header.id;
    const at = original.indexOf(source) + 1;
    const option = (id: string): HTMLElement => {
      const row = within(list())
        .getAllByRole('option')
        .find(item => item.dataset['value'] === id);
      if (!row) throw new Error('Missing order row');
      return row;
    };
    const expectChoice = (id: string): void => {
      expect(useShow.getState().openItemId).toBe(id);
      expect(within(list()).getByRole('option', {selected: true})).toBe(
        option(id),
      );
      expect(document.activeElement).toBe(option(id));
      expect(usePrepTarget.getState().target).toBeNull();
    };
    await user.click(option(source));
    if (operation === 'duplicate') await user.keyboard('{Control>}d{/Control}');
    if (operation === 'paste') {
      await user.keyboard('{Control>}c{/Control}{Control>}v{/Control}');
    }
    if (operation === 'palette') act(() => palette.current.insert('prayer'));
    if (operation === 'library') {
      await act(async () => {
        await insertSelectedSong(api, songId);
      });
    }
    await waitFor(() => expect(ids()).toHaveLength(original.length + 1));
    const added = ids()[at];
    if (added === undefined) throw new Error('Missing insertion');
    expect(original).not.toContain(added);
    expect(ids()[at + 1]).toBe(neighbour);
    if (deferRows) act(publish);
    await waitFor(() => expectChoice(added));
    const inserted = ids();
    for (const [key, expected, selected] of [
      ['z', original, source],
      ['y', inserted, added],
      ['z', original, source],
    ] as const) {
      await user.keyboard(`{Control>}${key}{/Control}`);
      await waitFor(() => {
        expect(ids()).toEqual(expected);
        expect(undoTimeline.get().busy).toBe(false);
      });
      if (deferRows) act(publish);
      await waitFor(() => expectChoice(selected));
    }
    expect(send).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  'restores the chosen rows and their cursor across deletion beside a header, multiple=%s',
  async multiple => {
    const {list, ids} = setup('prep', false, {secondSection: true});
    renderHook(() => useUndoReveal(undefined, 'prep'));
    const user = userEvent.setup();
    const original = ids();
    const row = within(list()).getByRole('option', {name: '다음 곡'});
    await user.click(row);
    if (multiple) {
      await user.keyboard('{Shift>}');
      await user.click(within(list()).getByRole('option', {name: '첫 곡'}));
      await user.keyboard('{/Shift}');
    }
    const chosen = multiple ? [firstId, lastId] : [lastId];
    const remaining = original.filter(id => !chosen.includes(id));
    for (const [key, expected, selection, focus] of [
      ['{Delete}', remaining, [secondHeaderId], secondHeaderId],
      ['{Control>}z{/Control}', original, chosen, chosen[0]],
      ['{Control>}y{/Control}', remaining, [secondHeaderId], secondHeaderId],
      ['{Control>}z{/Control}', original, chosen, chosen[0]],
    ] as const) {
      await user.keyboard(key);
      await waitFor(() => {
        expect(ids()).toEqual(expected);
        expect(undoTimeline.get().busy).toBe(false);
        expect(
          within(list())
            .getAllByRole('option', {selected: true})
            .map(item => item.dataset['value']),
        ).toEqual(selection);
        expect(document.activeElement?.getAttribute('data-value')).toBe(focus);
      });
    }
  },
);

it('restores the moved row beside a header on undo and redo', async () => {
  const {list, ids} = setup('prep', false, {secondSection: true});
  renderHook(() => useUndoReveal(undefined, 'prep'));
  const user = userEvent.setup();
  const original = ids();
  await user.click(within(list()).getByRole('option', {name: '다음 곡'}));
  await user.keyboard('{Control>}{ArrowUp}{/Control}');
  const moved = [original[0], lastId, firstId, secondHeaderId];
  await waitFor(() => expect(ids()).toEqual(moved));
  for (const [key, expected] of [
    ['z', original],
    ['y', moved],
  ] as const) {
    await user.keyboard(`{Control>}${key}{/Control}`);
    await waitFor(() => {
      expect(ids()).toEqual(expected);
      expect(undoTimeline.get().busy).toBe(false);
      const selected = within(list()).getByRole('option', {selected: true});
      expect(selected.dataset['value']).toBe(lastId);
      expect(document.activeElement).toBe(selected);
    });
  }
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
