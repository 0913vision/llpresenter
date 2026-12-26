import {act, fireEvent, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {emptyLiveState} from '@core/schema/live/live';
import {slideOf} from '@fixtures/core/slides';
import {useLive} from '@renderer/session/live';
import {openItem} from '@renderer/session/show/show';
import type {ServiceDocument} from '@core/schema/services/contentDocuments';
import {serviceItemClipboardFor} from '@renderer/session/service/serviceItemClipboard';
import {
  firstId,
  lastId,
  headerId,
  secondHeaderId,
  serviceId,
  setup,
} from '@fixtures/renderer/features/service/order/serviceOrderEditingFixtures';
import {useShow} from '@renderer/session/show/showStore';

afterEach(() => {
  delete window.llp;
});

function selectedIds(): Array<string | null> {
  return screen
    .getAllByRole('option', {selected: true})
    .map(row => row.getAttribute('data-value'));
}

describe('service order clipboard commands', () => {
  it('undoes an insertion with focus on the recorded choice even if another row held focus', async () => {
    const {ids} = setup('prep');
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    await user.click(first);
    screen.getByRole('option', {name: '다음 곡'}).focus();
    await user.keyboard('{Control>}d{/Control}');
    await waitFor(() => expect(ids()).toHaveLength(4));
    await waitFor(() => expect(selectedIds()).toEqual([ids()[2]]));
    await user.click(first);
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(ids()).toHaveLength(3));
    await waitFor(() => {
      expect(selectedIds()).toEqual([firstId]);
      expect(document.activeElement).toBe(first);
    });
  });

  it.each(['x', 'c'])(
    'takes the whole section with Ctrl+%s on a header',
    async key => {
      const {api, ids} = setup('prep', false, {secondSection: true});
      const user = userEvent.setup();
      await user.click(screen.getByRole('option', {name: '제목'}));
      await user.keyboard(`{Control>}${key}{/Control}`);
      const clipboard = serviceItemClipboardFor(api);
      await waitFor(() => expect(clipboard.getCount()).toBe(3));
      expect(clipboard.createItems().map(item => item.kind)).toEqual([
        'header',
        'song',
        'song',
      ]);
      if (key === 'x') {
        await waitFor(() => expect(ids()).toEqual([secondHeaderId]));
        expect(api.content.edit).toHaveBeenCalledOnce();
        await user.keyboard('{Control>}z{/Control}');
        await waitFor(() =>
          expect(ids()).toEqual([headerId, firstId, lastId, secondHeaderId]),
        );
      } else {
        expect(ids()).toEqual([headerId, firstId, lastId, secondHeaderId]);
      }
    },
  );

  it('counts a selected child once and deletes only the chosen rows', async () => {
    const {ids} = setup('prep');
    const user = userEvent.setup();
    const header = screen.getByRole('option', {name: '제목'});
    await user.click(header);
    fireEvent.click(screen.getByRole('option', {name: '첫 곡'}), {
      ctrlKey: true,
    });
    fireEvent.contextMenu(header);
    for (const name of [/^3개 잘라내기/u, /^3개 복사/u, /^3개 복제/u]) {
      expect(screen.getByRole('menuitem', {name})).toBeDefined();
    }
    await user.click(screen.getByRole('menuitem', {name: /^2개 삭제/u}));
    await waitFor(() => expect(ids()).toEqual([lastId]));
  });

  it('cuts a range in one step and keeps the clipboard through undo and paste', async () => {
    const {api, ids, send} = setup('prep');
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    const last = screen.getByRole('option', {name: '다음 곡'});
    await user.click(first);
    fireEvent.click(last, {shiftKey: true});
    last.focus();
    await user.keyboard('{Control>}x{/Control}');
    await waitFor(() => expect(ids()).toEqual([headerId]));
    expect(selectedIds()).toEqual([headerId]);
    expect(api.content.edit).toHaveBeenCalledOnce();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(ids()).toEqual([headerId, firstId, lastId]));
    await waitFor(() => expect(selectedIds()).toEqual([firstId, lastId]));
    await user.click(screen.getByRole('option', {name: '제목'}));
    await user.keyboard('{Control>}v{/Control}');
    await waitFor(() => expect(ids()).toHaveLength(5));
    expect(ids().slice(3)).toEqual([firstId, lastId]);
    expect(send).not.toHaveBeenCalled();
  });

  it('cuts the menu target and pastes after another row', async () => {
    const {ids} = setup('prep');
    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole('option', {name: '첫 곡'}));
    await user.click(await screen.findByRole('menuitem', {name: /^잘라내기/u}));
    await waitFor(() => expect(ids()).toEqual([headerId, lastId]));
    await user.click(screen.getByRole('option', {name: '다음 곡'}));
    await user.keyboard('{Control>}v{/Control}');
    await waitFor(() => expect(ids()).toHaveLength(3));
    expect(ids().slice(0, 2)).toEqual([headerId, lastId]);
    expect(ids()[2]).not.toBe(firstId);
  });

  it('keeps the whole selection and clipboard when one item is live', async () => {
    const {api, ids} = setup('prep');
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    const last = screen.getByRole('option', {name: '다음 곡'});
    await user.click(first);
    fireEvent.click(last, {shiftKey: true});
    last.focus();
    const live = emptyLiveState();
    const slide = slideOf(1, 'lyrics');
    act(() =>
      useLive.setState({
        state: {
          ...live,
          layers: {
            ...live.layers,
            slide: {
              itemId: firstId,
              slideId: slide.id,
              position: 0,
              theme: slide.theme,
              texts: slide.texts,
              auto: {},
              next: null,
            },
          },
        },
      }),
    );
    await user.keyboard('{Control>}x{/Control}');
    expect(serviceItemClipboardFor(api).getCount()).toBe(0);
    expect(ids()).toEqual([headerId, firstId, lastId]);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it('keeps the rows when copying fails', async () => {
    const {api, onProblem, ids} = setup('prep');
    const user = userEvent.setup();
    await user.click(screen.getByRole('option', {name: '첫 곡'}));
    vi.spyOn(api.services, 'get').mockRejectedValueOnce(
      new Error('Read failed'),
    );
    await user.keyboard('{Control>}x{/Control}');
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(ids()).toEqual([headerId, firstId, lastId]);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it('waits for an in-flight copy when paste follows before the source read completes', async () => {
    const {api, document, ids} = setup('prep');
    const user = userEvent.setup();
    let finish: ((value: ServiceDocument) => void) | undefined;
    vi.spyOn(api.services, 'get').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    await user.click(screen.getByRole('option', {name: '첫 곡'}));
    await user.keyboard('{Control>}c{/Control}');
    await waitFor(() => expect(finish).toBeDefined());
    await user.keyboard('{Control>}v{/Control}');
    expect(api.content.edit).not.toHaveBeenCalled();
    await act(async () => {
      finish?.(document());
    });
    await waitFor(() => expect(ids()).toHaveLength(4));
  });

  it('leaves native cut, copy and paste keys to a row text field', async () => {
    const {api} = setup('prep');
    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole('option', {name: '제목'}));
    await user.click(
      await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
    );
    const field = await screen.findByRole('textbox');
    for (const [key, code] of [
      ['x', 'KeyX'],
      ['c', 'KeyC'],
      ['v', 'KeyV'],
    ] as const) {
      const event = new KeyboardEvent('keydown', {
        key,
        code,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent(field, event);
      expect(event.defaultPrevented).toBe(false);
      fireEvent.keyUp(field, {key, code, ctrlKey: true});
    }
    expect(serviceItemClipboardFor(api).getCount()).toBe(0);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it('copies in 진행 but does not change its 예배 순서', async () => {
    const {api, ids} = setup('show');
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    await user.click(first);
    first.focus();
    await user.keyboard('{Control>}c{/Control}');
    await waitFor(() =>
      expect(serviceItemClipboardFor(api).getCount()).toBe(1),
    );
    await user.keyboard('{Control>}v{/Control}');
    await user.keyboard('{Control>}d{/Control}');
    await user.keyboard('{Delete}');
    expect(ids()).toEqual([headerId, firstId, lastId]);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it.each(['prep'] as const)(
    'copies a Shift-selected range and pastes it after the cursor in %s as one undo step',
    async workspace => {
      const {api, ids, send, list} = setup(workspace);
      const user = userEvent.setup();
      const first = screen.getByRole('option', {name: '첫 곡'});
      const last = screen.getByRole('option', {name: '다음 곡'});
      await user.click(first);
      fireEvent.click(last, {shiftKey: true});
      expect(selectedIds()).toEqual([firstId, lastId]);
      last.focus();
      await user.keyboard('{Control>}c{/Control}');
      await waitFor(() =>
        expect(serviceItemClipboardFor(api).getCount()).toBe(2),
      );
      await user.keyboard('{Control>}v{/Control}');
      await waitFor(() => expect(ids()).toHaveLength(5));
      expect(ids().slice(0, 3)).toEqual([headerId, firstId, lastId]);
      await waitFor(() => expect(selectedIds()).toEqual(ids().slice(3)));
      await waitFor(() =>
        expect(document.activeElement).toBe(
          list().querySelector(`[role="option"][data-value="${ids().at(-1)}"]`),
        ),
      );
      expect(api.content.edit).toHaveBeenCalledOnce();
      expect(send).not.toHaveBeenCalled();
      list().querySelector<HTMLElement>('[tabindex="0"]')?.focus();
      await user.keyboard('{Control>}z{/Control}');
      await waitFor(() => expect(ids()).toEqual([headerId, firstId, lastId]));
      await user.keyboard('{Control>}y{/Control}');
      await waitFor(() => expect(ids()).toHaveLength(5));
      expect(api.content.edit).toHaveBeenCalledTimes(3);
    },
  );

  it('toggles individual rows with Ctrl, extends with Shift arrows and collapses with a plain arrow', async () => {
    setup('prep');
    const first = screen.getByRole('option', {name: '첫 곡'});
    const last = screen.getByRole('option', {name: '다음 곡'});
    const header = screen.getByRole('option', {name: '제목'});
    fireEvent.click(header);
    fireEvent.click(last, {ctrlKey: true});
    expect(selectedIds()).toEqual([headerId, lastId]);
    fireEvent.click(last, {ctrlKey: true});
    expect(selectedIds()).toEqual([headerId]);
    fireEvent.click(first);
    first.focus();
    fireEvent.keyDown(first, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      shiftKey: true,
    });
    expect(selectedIds()).toEqual([firstId, lastId]);
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, {key: 'ArrowUp', code: 'ArrowUp'});
    expect(selectedIds()).toEqual([firstId]);
  });

  it('uses the multi-selection from the context menu and the clicked row as its paste anchor', async () => {
    const {api, ids} = setup('prep');
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    const last = screen.getByRole('option', {name: '다음 곡'});
    fireEvent.click(first);
    fireEvent.click(last, {ctrlKey: true});
    fireEvent.contextMenu(first);
    await user.click(await screen.findByRole('menuitem', {name: /^2개 복사/u}));
    await waitFor(() =>
      expect(serviceItemClipboardFor(api).getCount()).toBe(2),
    );
    fireEvent.contextMenu(first);
    await user.click(await screen.findByRole('menuitem', {name: /^붙여넣기/u}));
    await waitFor(() => expect(ids()).toHaveLength(5));
    expect(ids()[0]).toBe(headerId);
    expect(ids()[1]).toBe(firstId);
    expect(ids()[4]).toBe(lastId);
  });

  it('allows copying a read-only source and refuses paste there', async () => {
    const {api, ids} = setup('prep', true);
    const user = userEvent.setup();
    const first = screen.getByRole('option', {name: '첫 곡'});
    fireEvent.contextMenu(first);
    expect(
      screen
        .getByRole('menuitem', {name: /^복사/u})
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
    expect(
      screen
        .getByRole('menuitem', {name: /^잘라내기/u})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await user.click(screen.getByRole('menuitem', {name: /^복사/u}));
    await waitFor(() =>
      expect(serviceItemClipboardFor(api).getCount()).toBe(1),
    );
    fireEvent.contextMenu(first);
    expect(
      screen
        .getByRole('menuitem', {name: /^붙여넣기/u})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await user.keyboard('{Escape}');
    first.focus();
    await user.keyboard('{Control>}x{/Control}');
    await user.keyboard('{Control>}v{/Control}');
    expect(ids()).toHaveLength(3);
    expect(api.content.edit).not.toHaveBeenCalled();
  });

  it('does not change global selection after the list unmounts during a paste', async () => {
    const {api, view} = setup('prep');
    const user = userEvent.setup();
    await act(async () => {
      await serviceItemClipboardFor(api).copy(serviceId, new Set([firstId]));
    });
    const edit = api.content.edit;
    let finish: (() => void) | undefined;
    vi.spyOn(api.content, 'edit').mockImplementationOnce(async command => {
      await new Promise<void>(resolve => {
        finish = resolve;
      });
      return edit(command);
    });
    await user.click(screen.getByRole('option', {name: '첫 곡'}));
    await user.keyboard('{Control>}v{/Control}');
    await waitFor(() => expect(finish).toBeDefined());
    view.unmount();
    await act(async () => {
      finish?.();
    });
    expect(useShow.getState().openItemId).toBe(firstId);
  });

  it('does not replace the current item selection after the operator changes it while a paste saves', async () => {
    const {api, list} = setup('prep');
    const user = userEvent.setup();
    await act(async () => {
      await serviceItemClipboardFor(api).copy(serviceId, new Set([firstId]));
    });
    const original = api.content.edit;
    let finish: (() => void) | undefined;
    vi.spyOn(api.content, 'edit').mockImplementationOnce(async command => {
      await new Promise<void>(resolve => {
        finish = resolve;
      });
      return original(command);
    });
    fireEvent.click(screen.getByRole('option', {name: '첫 곡'}));
    list().querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    await user.keyboard('{Control>}v{/Control}');
    await waitFor(() => expect(finish).toBeDefined());
    act(() => openItem(lastId));
    await act(async () => {
      finish?.();
    });
    expect(useShow.getState().openItemId).toBe(lastId);
  });
});
