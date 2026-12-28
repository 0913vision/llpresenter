import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  act,
  fireEvent,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {emptyLiveState} from '@core/schema/live/live';
import type {MonitorList} from '@core/schema/screens/monitors';
import {wideMonitorArrangement} from '@fixtures/renderer/features/screens/monitorArrangement';
import type {
  SettingsDocument,
  SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import type {EditResult} from '@core/schema/services/contentEdit';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {useLive} from '@renderer/session/live';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {NotificationCard} from '@renderer/ui/popups/Notification';
import type {Notice} from '@renderer/ui/popups/notices';
import {ScreenList} from '@renderer/features/screens/list/ScreenList';
import {useScreensSelection} from '@renderer/features/screens/selection';
import {
  MAIN_ID,
  CAPTIONS_ID,
  STAGE_ID,
  screensDocument,
} from '@fixtures/core/screenDocuments';

const CREATED_ID = '00000000-0000-4000-8000-000000000201';

function setup(
  initial: SettingsDocument = screensDocument(),
  held?: Promise<void>,
  extras: {
    readonly monitors?: MonitorList;
    readonly preferences?: SettingsDocument;
  } = {},
) {
  const {monitors = [], preferences} = extras;
  let document = initial;
  const deleted: SettingsDocument[] = [];
  const restored: SettingsDocument[] = [];
  const listeners = new Set<(next: SettingsDocument) => void>();
  const send = vi.fn();
  const edit = vi.fn<(request: SettingsEdit) => Promise<EditResult>>(
    async request => {
      await held;
      if (
        (request.type === 'settings.undoDelete' ||
          request.type === 'settings.redoDelete') &&
        request.area === 'screens'
      ) {
        const from =
          request.type === 'settings.undoDelete' ? deleted : restored;
        const to = request.type === 'settings.undoDelete' ? restored : deleted;
        const previous = from.pop();
        if (!previous) throw new Error('Missing screen history');
        to.push(document);
        document = {...previous, revision: document.revision + 1};
        for (const listener of listeners) listener(document);
        return {ok: true, value: {id: 'screens', revision: document.revision}};
      }
      if (request.name !== 'screens' || document.name !== 'screens') {
        throw new Error('Unexpected edit');
      }
      if (request.value.screens.length < document.value.screens.length) {
        deleted.push(document);
        restored.length = 0;
      }
      document = {
        ...document,
        revision: document.revision + 1,
        value: request.value,
      };
      for (const listener of listeners) listener(document);
      return {ok: true, value: {id: 'screens', revision: document.revision}};
    },
  );
  window.llp = mockLlpApi({
    live: {send},
    monitors: {get: () => Promise.resolve(monitors)},
    settings: {
      get: ({name}) =>
        Promise.resolve(
          name === 'preferences' && preferences !== undefined
            ? preferences
            : document,
        ),
      edit,
      subscribe: listener => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  });
  useLive.setState({state: emptyLiveState()});
  const onProblem = vi.fn<(notice: Notice) => void>();
  const view = render(<ScreenList onProblem={onProblem} />);
  return {edit, send, view, onProblem};
}

async function add(label: string, method: string) {
  const button = await screen.findByRole('button', {name: `새 ${label} 화면`});
  await waitFor(() =>
    expect(button.getAttribute('aria-disabled')).not.toBe('true'),
  );
  await userEvent.click(button);
  await userEvent.click(
    within(screen.getByRole('menu', {name: `${label} 화면 추가`})).getByRole(
      'menuitem',
      {name: method},
    ),
  );
}

beforeEach(() => {
  useScreensSelection.setState({selection: {id: null}});
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(CREATED_ID);
});
afterEach(() => {
  cleanup();
  delete window.llp;
  useLive.setState({state: null});
  resetTooltips();
  vi.restoreAllMocks();
});

const EXTRA_ID = '00000000-0000-4000-8000-0000000000aa';

/** The sample screens plus a second 회중 화면, so the first one can be deleted. */
function withExtraAudience(
  access: 'editable' | 'readOnly' = 'editable',
  extraName = '보조 회중 화면',
) {
  const base = screensDocument();
  if (base.name !== 'screens') throw new Error('Expected screens');
  const document = settingsDocument('screens', {
    screens: [
      ...base.value.screens,
      {
        id: EXTRA_ID,
        name: extraName,
        kind: 'audience',
        method: 'window',
      },
    ],
  });
  return {...document, access};
}

describe('screen creation and group outputs', () => {
  it('lists audience, stage and broadcast groups in the same order as the toolbar', async () => {
    setup();
    await screen.findByRole('option', {name: '회중 화면'});
    expect(
      screen.getAllByRole('option').map(row => row.dataset['value']),
    ).toEqual([MAIN_ID, STAGE_ID, CAPTIONS_ID]);
    fireEvent.keyDown(screen.getByRole('option', {name: '회중 화면'}), {
      key: 'ArrowDown',
    });
    expect(useScreensSelection.getState().selection).toEqual({id: STAGE_ID});
    fireEvent.keyDown(screen.getByRole('option', {name: '무대 화면'}), {
      key: 'ArrowDown',
    });
    expect(useScreensSelection.getState().selection).toEqual({id: CAPTIONS_ID});
  });

  it('lists screen commands in spec order and disables delete with its reason for the last screen of a kind', async () => {
    setup();
    const contextTarget = await screen.findByRole('option', {
      name: '회중 화면',
    });
    fireEvent.contextMenu(contextTarget);
    expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
    const rows = () =>
      [
        ...screen
          .getByRole('menu')
          .querySelectorAll('[role="menuitem"], [role="separator"]'),
      ].map(row => row.textContent);
    const expected = ['이름 바꾸기', '', '사용', '', '삭제'];
    const remove = () => screen.getByRole('menuitem', {name: '삭제'});
    expect(rows()).toEqual(expected);
    expect(remove().getAttribute('aria-disabled')).toBe('true');
    await userEvent.hover(remove());
    expect((await screen.findByRole('tooltip')).textContent).toBe(
      '마지막 회중 화면은 삭제할 수 없습니다.',
    );
    fireEvent.keyDown(screen.getByRole('menu'), {key: 'Escape'});
    fireEvent.contextMenu(screen.getByRole('option', {name: '방송 화면'}));
    expect(rows()).toEqual(expected);
    await userEvent.hover(remove());
    expect((await screen.findByRole('tooltip')).textContent).toBe(
      '마지막 방송 화면은 삭제할 수 없습니다.',
    );
    fireEvent.keyDown(screen.getByRole('menu'), {key: 'Escape'});
    fireEvent.contextMenu(screen.getByRole('option', {name: '무대 화면'}));
    expect(rows()).toEqual(expected);
    await userEvent.hover(remove());
    expect((await screen.findByRole('tooltip')).textContent).toBe(
      '마지막 무대 화면은 삭제할 수 없습니다.',
    );
  });

  it('toggles only the clicked output and waits for main confirmation', async () => {
    const {send, edit} = setup();
    const row = await screen.findByRole('option', {name: '회중 화면'});
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByRole('menuitem', {name: '사용'}));
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'output.set',
      screenId: MAIN_ID,
      on: true,
    });
    expect(useLive.getState().state?.outputs[MAIN_ID]).toBeUndefined();
    expect(useScreensSelection.getState().selection).toEqual({id: MAIN_ID});
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {[MAIN_ID]: true}},
      }),
    );
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByRole('menuitem', {name: '사용 안 함'}));
    expect(send).toHaveBeenLastCalledWith({
      type: 'output.set',
      screenId: MAIN_ID,
      on: false,
    });
    expect(edit).not.toHaveBeenCalled();
  });

  it('reports a failed output toggle without changing confirmed output', async () => {
    const {send, onProblem} = setup();
    send.mockImplementation(() => {
      throw new Error('Transport failed');
    });
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '회중 화면'}),
    );
    fireEvent.click(screen.getByRole('menuitem', {name: '사용'}));
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({title: '화면 출력을 변경하지 못했습니다.'}),
    );
    expect(useLive.getState().state?.outputs[MAIN_ID]).toBeUndefined();
  });

  it('allows an NDI screen to send an enable command', async () => {
    const {send} = setup(
      settingsDocument('screens', {
        screens: [
          {id: MAIN_ID, name: 'Network', method: 'ndi', kind: 'audience'},
        ],
      }),
    );
    fireEvent.contextMenu(await screen.findByRole('option', {name: 'Network'}));
    const enable = screen.getByRole('menuitem', {name: '사용'});
    expect(enable.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(enable);
    expect(send).toHaveBeenCalledWith({
      type: 'output.set',
      screenId: MAIN_ID,
      on: true,
    });
  });

  it('focuses the selected row after undo removes a screen, including after redo and notice undo', async () => {
    const {onProblem} = setup(screensDocument(), undefined, {
      monitors: wideMonitorArrangement,
    });
    await add('회중', '모니터 2(1920×1080) 회중 화면');
    const added = () => screen.getByRole('option', {name: '새 회중 화면'});
    const selected = () => screen.getByRole('option', {name: '회중 화면'});
    await waitFor(() => expect(document.activeElement).toBe(added()));
    await userEvent.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(document.activeElement).toBe(selected()));
    expect(selected().getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{Control>}y{/Control}');
    await waitFor(() => expect(added()).toBeDefined());
    expect(document.activeElement).toBe(selected());
    await userEvent.click(added());
    const notice = onProblem.mock.calls.at(-1)?.[0];
    if (notice === undefined) throw new Error('Missing transfer notice');
    const card = render(
      <NotificationCard notice={notice} onClose={() => card.unmount()} />,
    );
    await userEvent.click(screen.getByRole('button', {name: '되돌리기'}));
    await waitFor(() => expect(document.activeElement).toBe(selected()));
  });

  it('adds and assigns a monitor in one revision and releases its previous screen', async () => {
    const {send, edit} = setup(screensDocument(), undefined, {
      monitors: wideMonitorArrangement,
    });
    await add('회중', '모니터 2(1920×1080) 회중 화면');
    await screen.findByRole('option', {name: '새 회중 화면'});
    expect(edit).toHaveBeenCalledOnce();
    const request = edit.mock.calls[0]?.[0];
    expect(document.activeElement).toBe(
      screen.getByRole('option', {name: '새 회중 화면'}),
    );
    if (request?.name !== 'screens') throw new Error('Missing screen creation');
    expect(
      request.value.screens.find(screen => screen.id === MAIN_ID)?.display,
    ).toBeUndefined();
    const created = request.value.screens.at(-1);
    expect(created).toMatchObject({
      id: CREATED_ID,
      method: 'fullscreen',
      display: {id: 2, number: 2},
    });
    expect(created).not.toHaveProperty('monitor');
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    {draft: '', reason: '이름을 입력하십시오.'},
    {
      draft: '방송 화면',
      reason: '같은 이름의 화면이 있습니다. 다른 이름을 입력하십시오.',
    },
  ])(
    'shows inline draft validation for $reason before committing',
    async ({draft, reason}) => {
      const {edit} = setup();
      fireEvent.contextMenu(
        await screen.findByRole('option', {name: '회중 화면'}),
      );
      await userEvent.click(
        await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
      );
      const field = await screen.findByRole('textbox', {
        name: '회중 화면 이름',
      });
      await userEvent.clear(field);
      if (draft !== '') await userEvent.type(field, draft);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      await hoverForTooltip(field);
      expect(screen.getByRole('tooltip').textContent).toBe(reason);
      resetTooltips();
      vi.useRealTimers();
      await userEvent.keyboard('{Enter}');
      expect(screen.getByRole('textbox', {name: '회중 화면 이름'})).toBe(field);
      expect(edit).not.toHaveBeenCalled();
      await userEvent.clear(field);
      await userEvent.type(field, '고친 이름');
      expect(field.getAttribute('aria-invalid')).toBeNull();
      await userEvent.keyboard('{Enter}');
      await screen.findByRole('option', {name: '고친 이름'});
      expect(edit).toHaveBeenCalledOnce();
    },
  );

  it.each(['', '방송 화면'])(
    'restores the saved name on blur after invalid draft %j',
    async draft => {
      const {edit} = setup();
      fireEvent.contextMenu(
        await screen.findByRole('option', {name: '회중 화면'}),
      );
      await userEvent.click(
        await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
      );
      const field = await screen.findByRole('textbox', {
        name: '회중 화면 이름',
      });
      await userEvent.clear(field);
      if (draft !== '') await userEvent.type(field, draft);
      await userEvent.keyboard('{Enter}');
      expect(screen.getByRole('textbox', {name: '회중 화면 이름'})).toBe(field);
      expect(edit).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('option', {name: '무대 화면'}));
      expect(
        screen.queryByRole('textbox', {name: '회중 화면 이름'}),
      ).toBeNull();
      expect(screen.getByRole('option', {name: '회중 화면'})).toBeDefined();
      expect(edit).not.toHaveBeenCalled();
    },
  );

  it('hands focused keyboard-menu rename off after cleanup and saves only once', async () => {
    const {edit} = setup();
    const row = await screen.findByRole('option', {name: '회중 화면'});
    row.focus();
    fireEvent.keyDown(row, {key: 'ContextMenu'});
    await userEvent.click(
      await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
    );
    const field = await screen.findByRole('textbox', {name: '회중 화면 이름'});
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(edit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Control>}a{/Control}새 이름{Enter}');
    await screen.findByRole('option', {name: '새 이름'});
    expect(edit).toHaveBeenCalledOnce();
  });

  it('passes F2 through and starts rename with Enter and returns focus on Escape', async () => {
    const {edit} = setup();
    const row = await screen.findByRole('option', {name: '회중 화면'});
    row.focus();
    const mockBubble = vi.fn();
    document.addEventListener('keydown', mockBubble, {once: true});
    expect(fireEvent.keyDown(row, {key: 'F2', code: 'F2'})).toBe(true);
    expect(mockBubble).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox', {name: '회중 화면 이름'})).toBeNull();
    await userEvent.keyboard('{Enter}');
    const field = await screen.findByRole('textbox', {
      name: '회중 화면 이름',
    });
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard('{Delete}{Escape}');
    expect(document.activeElement).toBe(row);
    expect(edit).not.toHaveBeenCalled();
  });

  it('reports the last screen restriction and ignores modified keys', async () => {
    const {edit, onProblem} = setup();
    const row = await screen.findByRole('option', {name: '무대 화면'});
    row.focus();
    await userEvent.keyboard('{Control>}{Delete}{Enter}{/Control}');
    expect(onProblem).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.keyboard('{Delete}');
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '마지막 무대 화면은 삭제할 수 없습니다.',
      }),
    );
    expect(document.activeElement).toBe(row);
    expect(edit).not.toHaveBeenCalled();
  });

  it.each(['Delete', 'menu'])(
    'chooses the next row across groups after removal by %s',
    async method => {
      const {onProblem} = setup(withExtraAudience());
      const row = await screen.findByRole('option', {name: '보조 회중 화면'});
      await userEvent.click(row);
      if (method === 'Delete') {
        await userEvent.keyboard('{Delete}');
      } else {
        fireEvent.contextMenu(row);
        await userEvent.click(
          await screen.findByRole('menuitem', {name: '삭제'}),
        );
      }
      const next = screen.getByRole('option', {name: '무대 화면'});
      await waitFor(() => expect(document.activeElement).toBe(next));
      expect(next.getAttribute('aria-selected')).toBe('true');
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({title: '보조 회중 화면 삭제함'}),
      );
    },
  );

  it('chooses the previous row on Delete and restores the removed row from the notice', async () => {
    const base = screensDocument();
    if (base.name !== 'screens') throw new Error('Expected screens');
    const {onProblem} = setup(
      settingsDocument('screens', {
        screens: [
          ...base.value.screens,
          {
            id: EXTRA_ID,
            name: '보조 방송 화면',
            kind: 'broadcast',
            method: 'capture',
          },
        ],
      }),
    );
    const row = await screen.findByRole('option', {name: '보조 방송 화면'});
    await userEvent.click(row);
    await userEvent.keyboard('{Delete}');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: '방송 화면'}),
      ),
    );
    const notice = onProblem.mock.calls.at(-1)?.[0];
    expect(notice).toMatchObject({
      title: '보조 방송 화면 삭제함',
      actions: [{label: '되돌리기'}],
    });
    const close = vi.fn();
    const stop = notice?.subscribeUntilResolved?.(close);
    expect(close).not.toHaveBeenCalled();
    await act(async () => {
      notice?.actions?.[0]?.onSelect();
    });
    expect(close).toHaveBeenCalledOnce();
    stop?.();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: '보조 방송 화면'}),
      ),
    );
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true');
  });

  it('offers delete for a screen that is not the last of its group', async () => {
    setup(withExtraAudience());
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '회중 화면'}),
    );
    expect(
      [...screen.getByRole('menu').querySelectorAll('[role="menuitem"]')].map(
        row => row.textContent,
      ),
    ).toEqual(['이름 바꾸기', '사용', '삭제']);
  });

  it('undoes a pending screen deletion once and focuses the restored row after each undo', async () => {
    const save = Promise.withResolvers<undefined>();
    const {edit} = setup(withExtraAudience(), save.promise);
    const row = () => screen.getByRole('option', {name: '회중 화면'});
    await userEvent.click(
      await screen.findByRole('option', {name: '회중 화면'}),
    );
    await userEvent.keyboard('{Delete}{Control>}z{/Control}');
    expect(edit).toHaveBeenCalledOnce();
    await act(async () => save.resolve(undefined));
    const restored = async () => {
      await waitFor(() => expect(document.activeElement).toBe(row()));
      expect(row().getAttribute('aria-selected')).toBe('true');
    };
    await restored();
    expect(edit).toHaveBeenCalledTimes(2);
    await userEvent.keyboard('{Control>}y{/Control}');
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: '회중 화면'})).toBeNull(),
    );
    await userEvent.keyboard('{Control>}z{/Control}');
    await restored();
    expect(edit).toHaveBeenCalledTimes(4);
  });

  it('deletes immediately without a confirmation and preserves the other screens', async () => {
    const {edit, send} = setup(withExtraAudience());
    const row = await screen.findByRole('option', {name: '회중 화면'});
    await userEvent.click(row);
    fireEvent.contextMenu(row);
    await userEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: '회중 화면'})).toBeNull(),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      (
        await screen.findByRole('option', {name: '보조 회중 화면'})
      ).getAttribute('aria-selected'),
    ).toBe('true');
    const request = edit.mock.calls[0]?.[0];
    if (request?.name !== 'screens') throw new Error('Missing removal');
    expect(request.value.screens.map(screen => screen.id)).toEqual([
      CAPTIONS_ID,
      STAGE_ID,
      EXTRA_ID,
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole('option', {name: '보조 회중 화면'}),
    );
    await userEvent.keyboard('{Control>}z{/Control}');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: '회중 화면'}),
      ),
    );
  });

  it('disables row lifecycle actions in read-only settings', async () => {
    const {edit, send} = setup(withExtraAudience('readOnly'));
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '회중 화면'}),
    );
    const rename = await screen.findByRole('menuitem', {name: '이름 바꾸기'});
    expect(rename.getAttribute('aria-disabled')).toBe('true');
    expect(
      screen
        .getByRole('menuitem', {name: '삭제'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await userEvent.click(rename);
    await userEvent.click(screen.getByRole('menuitem', {name: '사용'}));
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'output.set',
      screenId: MAIN_ID,
      on: true,
    });
    expect(edit).not.toHaveBeenCalled();
  });

  it('gives the newer-file reason before the last-screen reason on a read-only document', async () => {
    const base = screensDocument();
    setup({...base, access: 'readOnly'});
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '방송 화면'}),
    );
    await userEvent.hover(await screen.findByRole('menuitem', {name: '삭제'}));
    expect((await screen.findByRole('tooltip')).textContent).toBe(
      '새 버전의 파일이라 바꿀 수 없습니다.',
    );
  });

  it('disables creation at the shared screen limit', async () => {
    const screens = Array.from({length: 200}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: 'audience',
      method: 'window',
    }));
    const {edit} = setup(settingsDocument('screens', {screens}));
    await screen.findByRole('option', {name: 'Screen 0'});
    const button = screen.getByRole('button', {name: '새 회중 화면'});
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(edit).not.toHaveBeenCalled();
  });

  it('windows long lists and navigates to the last and first rows', async () => {
    const screens = Array.from({length: 200}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: 'audience',
      method: 'ndi',
    }));
    setup(settingsDocument('screens', {screens}));
    const first = await screen.findByRole('option', {name: 'Screen 0'});
    expect(screen.getAllByRole('option').length).toBeLessThan(30);
    first.focus();
    fireEvent.keyDown(first, {key: 'End'});
    const last = await screen.findByRole('option', {name: 'Screen 199'});
    expect(document.activeElement).toBe(last);
    expect(last.getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('option').length).toBeLessThan(30);
    fireEvent.keyDown(last, {key: 'Home'});
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: 'Screen 0'}),
      ),
    );
  });

  it('retains focused rows while scrolling away and resumes keyboard navigation', async () => {
    const screens = Array.from({length: 200}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: 'audience',
      method: 'ndi',
    }));
    setup(settingsDocument('screens', {screens}));
    const first = await screen.findByRole('option', {name: 'Screen 0'});
    first.focus();
    const viewport = screen.getByRole('listbox').parentElement?.parentElement;
    if (viewport === undefined || viewport === null) {
      throw new Error('Missing viewport');
    }
    viewport.scrollTop = 1500;
    fireEvent.scroll(viewport);
    await screen.findByRole('option', {name: 'Screen 50'});
    expect(document.activeElement).toBe(first);
    expect(screen.getAllByRole('option').length).toBeLessThan(30);
    fireEvent.keyDown(first, {key: 'ArrowDown'});
    const next = await screen.findByRole('option', {name: 'Screen 1'});
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute('aria-selected')).toBe('true');
  });

  it('reveals a screen selected from outside the list', async () => {
    const screens = Array.from({length: 100}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: 'audience',
      method: 'ndi',
    }));
    setup(settingsDocument('screens', {screens}));
    await screen.findByRole('option', {name: 'Screen 0'});
    const target = screens[99];
    if (target === undefined) throw new Error('Missing screen');
    act(() => useScreensSelection.getState().select(target.id));
    const selected = await screen.findByRole('option', {name: 'Screen 99'});
    expect(selected.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the scroll position when output status changes', async () => {
    const screens = Array.from({length: 100}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: 'audience',
      method: 'ndi',
    }));
    setup(settingsDocument('screens', {screens}));
    await screen.findByRole('option', {name: 'Screen 0'});
    const viewport = screen.getByRole('listbox').parentElement?.parentElement;
    if (viewport === undefined || viewport === null) {
      throw new Error('Missing viewport');
    }
    viewport.scrollTop = 1500;
    fireEvent.scroll(viewport);
    await screen.findByRole('option', {name: 'Screen 50'});
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {example: true}},
      }),
    );
    expect(viewport.scrollTop).toBe(1500);
  });

  it('navigates across groups even when the audience rows are windowed', async () => {
    const screens = Array.from({length: 101}, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      name: `Screen ${index}`,
      kind: index === 100 ? 'stage' : 'audience',
      method: 'ndi',
    }));
    setup(settingsDocument('screens', {screens}));
    const first = await screen.findByRole('option', {name: 'Screen 0'});
    first.focus();
    fireEvent.keyDown(first, {key: 'End'});
    const stage = await screen.findByRole('option', {name: 'Screen 100'});
    expect(document.activeElement).toBe(stage);
    fireEvent.keyDown(stage, {key: 'ArrowUp'});
    const lastAudience = await screen.findByRole('option', {name: 'Screen 99'});
    expect(document.activeElement).toBe(lastAudience);
    expect(lastAudience.getAttribute('aria-selected')).toBe('true');
  });

  it('includes NDI outputs in the group toggle', async () => {
    const {send} = setup(
      settingsDocument('screens', {
        screens: [
          {id: MAIN_ID, name: 'Local', kind: 'audience', method: 'window'},
          {id: CAPTIONS_ID, name: 'Network', kind: 'audience', method: 'ndi'},
        ],
      }),
    );
    await screen.findByRole('option', {name: 'Local'});
    await userEvent.click(screen.getByRole('button', {name: '회중 출력'}));
    expect(send).toHaveBeenLastCalledWith({
      type: 'live.batch',
      commands: [
        {type: 'output.set', screenId: MAIN_ID, on: true},
        {type: 'output.set', screenId: CAPTIONS_ID, on: true},
      ],
    });
  });
  it('adds an unassigned Audience screen, selects it, and leaves output off', async () => {
    const {edit, send} = setup();
    await add('회중', '새 창');
    expect(
      (await screen.findByRole('option', {name: '새 회중 화면'})).getAttribute(
        'aria-selected',
      ),
    ).toBe('true');
    const request = edit.mock.calls[0]?.[0];
    if (request?.name !== 'screens') throw new Error('Missing screen creation');
    expect(request.value.screens.at(-1)).toMatchObject({
      id: CREATED_ID,
      kind: 'audience',
      method: 'window',
      alwaysOnTop: false,
    });
    expect(request.value.screens.at(-1)?.display).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('starts a new screen with 항상 위 off and no 절전 막기 field', async () => {
    const {edit} = setup(screensDocument());
    await add('회중', '새 창');
    await screen.findByRole('option', {name: '새 회중 화면'});
    const request = edit.mock.calls[0]?.[0];
    if (request?.name !== 'screens') throw new Error('Missing screen creation');
    const created = request.value.screens.at(-1);
    expect(created).toMatchObject({alwaysOnTop: false});
    expect(created).not.toHaveProperty('preventSleep');
  });

  it('switches a new screen on when its group is on', async () => {
    const {send} = setup();
    await screen.findByRole('option', {name: '회중 화면'});
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {[MAIN_ID]: true}},
      }),
    );
    await add('회중', '새 창');
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'output.set',
        screenId: CREATED_ID,
        on: true,
      }),
    );
  });

  it('adds a Stage capture screen with the explicit output defaults', async () => {
    const {edit} = setup();
    await add('무대', '새 캡처 창');
    await screen.findByRole('option', {name: '새 무대 화면'});
    const request = edit.mock.calls[0]?.[0];
    if (request?.name !== 'screens') throw new Error('Missing screen creation');
    expect(request.value.screens.at(-1)).toMatchObject({
      kind: 'stage',
      method: 'capture',
      resolution: {width: 1920, height: 1080},
      alwaysOnTop: false,
    });
  });

  it('keeps empty groups usable and disables their output switch', async () => {
    const {send} = setup(settingsDocument('screens', {screens: []}));
    await add('무대', '새 창');
    await screen.findByRole('option', {name: '새 무대 화면'});
    expect(screen.getByRole('group', {name: '회중'})).toBeDefined();
    expect(
      screen
        .getByRole('button', {name: '회중 출력'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(send).not.toHaveBeenCalled();
  });

  it('does not write from a read-only creation button and explains why', async () => {
    const {edit} = setup({...screensDocument(), access: 'readOnly'});
    await screen.findByRole('option', {name: '회중 화면'});
    const button = screen.getByRole('button', {name: '새 회중 화면'});
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
    await hoverForTooltip(button);
    expect(screen.getByRole('tooltip').textContent).toContain(
      '새 버전의 파일이라 바꿀 수 없습니다.',
    );
    expect(edit).not.toHaveBeenCalled();
  });

  it('opens from the keyboard without moving row selection and restores opener focus', async () => {
    setup();
    await screen.findByRole('option', {name: '회중 화면'});
    const button = screen.getByRole('button', {name: '새 회중 화면'});
    const before = useScreensSelection.getState().selection;
    button.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu', {name: '회중 화면 추가'})).toBeDefined();
    expect(useScreensSelection.getState().selection).toBe(before);
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(button);
  });

  it('enables or disables only the System outputs of the selected group atomically', async () => {
    const {send, edit} = setup();
    await screen.findByRole('option', {name: '회중 화면'});
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {[MAIN_ID]: true}},
      }),
    );
    const button = screen.getByRole('button', {name: '회중 출력'});
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button);
    expect(send).toHaveBeenLastCalledWith({
      type: 'live.batch',
      commands: [{type: 'output.set', screenId: MAIN_ID, on: false}],
    });
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {[STAGE_ID]: true}},
      }),
    );
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(button);
    expect(send).toHaveBeenLastCalledWith({
      type: 'live.batch',
      commands: [{type: 'output.set', screenId: MAIN_ID, on: true}],
    });
    expect(edit).not.toHaveBeenCalled();
  });

  it('preserves a selection made while creation is waiting for the save', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    const {edit} = setup(screensDocument(), held);
    await add('회중', '새 창');
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    await userEvent.click(screen.getByRole('option', {name: '무대 화면'}));
    await act(async () => {
      release();
      await held;
    });
    await screen.findByRole('option', {name: '새 회중 화면'});
    expect(useScreensSelection.getState().selection).toEqual({id: STAGE_ID});
  });

  it('does not select a created screen after its workspace unmounts', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    const {edit, view} = setup(screensDocument(), held);
    await add('회중', '새 창');
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    const previous = useScreensSelection.getState().selection;
    view.unmount();
    await act(async () => {
      release();
      await held;
    });
    expect(useScreensSelection.getState().selection).toBe(previous);
  });
});

describe('screen row drags', () => {
  it('keeps the selection when a native row drag ends in a click', async () => {
    setup();
    const row = await screen.findByRole('option', {name: '무대 화면'});
    const previous = useScreensSelection.getState().selection;

    fireEvent.dragStart(row, {
      dataTransfer: {setData: vi.fn(), setDragImage: vi.fn()},
    });
    fireEvent.dragEnd(row);
    fireEvent.click(row, {detail: 1});
    expect(useScreensSelection.getState().selection).toBe(previous);
    fireEvent.pointerDown(row);
    fireEvent.click(row, {detail: 1});

    expect(useScreensSelection.getState().selection.id).toBe(STAGE_ID);
  });
});
