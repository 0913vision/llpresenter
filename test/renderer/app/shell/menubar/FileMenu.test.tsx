import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import {shortcutCommands} from '@core/shortcuts/registry';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {applyService} from '@renderer/session/show/show';
import {useLive} from '@renderer/session/live';
import {emptyLiveState} from '@core/schema/live/live';
import {createServiceId} from '@core/schema/common/ids';
import {
  ids,
  librarySongs,
  templateDocument,
  templateEntries,
  titles,
} from '@fixtures/core/serviceList';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {MenuBar} from '@renderer/app/shell/menubar/MenuBar';
import {ServiceOrderHeader} from '@renderer/features/service/order/picker/ServiceOrderHeader';
import {useShow} from '@renderer/session/show/showStore';

function renderWithTitle(): void {
  render(
    <>
      <MenuBar title="" />
      <ServiceOrderHeader />
    </>,
  );
}

function setup() {
  const edit = vi.fn(() =>
    Promise.resolve({
      ok: true as const,
      value: {id: ids.template, revision: 1},
    }),
  );
  const send = vi.fn();
  window.llp = mockLlpApi({
    templates: {
      list: () => Promise.resolve(templateEntries),
      get: () => Promise.resolve(templateDocument),
    },
    songs: {list: () => Promise.resolve(librarySongs)},
    content: {edit},
    live: {send},
  });
  return {edit, send};
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  applyService(null);
  useLive.setState({state: null});
});

afterEach(() => {
  resetTooltips();
  applyService(null);
  delete window.llp;
});

describe('the 파일 menu', () => {
  it.each(['menu', 'shortcut'])(
    'opens the service picker through the %s without changing output',
    async source => {
      const {send} = setup();
      const id = createServiceId('00000000-0000-4000-8000-000000000409');
      const service = {
        id,
        revision: 1,
        name: '저녁 예배',
        readOnly: false,
        rows: [],
        tiles: {},
      };
      if (window.llp === undefined) throw new Error('Missing mock API');
      const list = vi.spyOn(window.llp.services, 'list').mockResolvedValue([
        {
          id,
          name: service.name,

          access: 'editable',
        },
      ]);
      const open = vi
        .spyOn(window.llp.service, 'open')
        .mockResolvedValue({ok: true, value: service});
      renderWithTitle();
      if (source === 'menu') {
        await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
        const items = screen
          .getAllByRole('menuitem')
          .map(row => row.textContent);
        expect(items[items.indexOf('새 예배') + 1]).toBe('예배 열기…Ctrl O');
        expect(items[items.indexOf('새 예배') + 2]).toBe('백업에서 열기…');
        expect(
          screen
            .getByRole('menuitem', {name: '백업에서 열기…'})
            .querySelector('.ll-i'),
        ).toBeNull();
        await userEvent.click(
          screen.getByRole('menuitem', {name: /^예배 열기/}),
        );
      } else {
        await userEvent.keyboard('{Control>}o{/Control}');
      }
      expect(screen.queryByRole('menu', {name: '파일'})).toBeNull();
      expect(
        await screen.findByRole('menu', {name: '예배 선택'}),
      ).toBeDefined();
      await userEvent.click(
        await screen.findByRole('menuitemradio', {name: /저녁 예배/}),
      );
      await waitFor(() => expect(useShow.getState().serviceId).toBe(id));
      expect(list).toHaveBeenCalledOnce();
      expect(open).toHaveBeenCalledExactlyOnceWith({serviceId: id});
      expect(screen.queryByRole('menu')).toBeNull();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('confirms a service selected through Ctrl O when output is live', async () => {
    setup();
    const api = window.llp;
    if (api === undefined) throw Error('Missing API');
    const id = createServiceId('00000000-0000-4000-8000-000000000409');
    vi.spyOn(api.services, 'list').mockResolvedValue([
      {
        id,
        name: 'Evening sermon',

        access: 'editable',
      },
    ]);
    const open = vi.spyOn(api.service, 'open').mockResolvedValue({
      ok: true,
      value: {
        id,
        revision: 1,
        name: 'Evening sermon',
        readOnly: false,
        rows: [],
        tiles: {},
      },
    });
    const idle = emptyLiveState();
    useLive.setState({
      state: {...idle, outputs: {screen: true}, stageMessage: 'Live'},
    });
    renderWithTitle();
    await userEvent.keyboard('{Control>}o{/Control}');
    await userEvent.click(
      await screen.findByRole('menuitemradio', {name: /Evening sermon/}),
    );
    const dialog = await screen.findByRole('alertdialog', {
      name: '모든 화면을 대기 화면으로 바꾸고 ‘Evening sermon’을 여시겠습니까?',
    });
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', {name: '취소'}),
    );
    expect(open).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the picker under the 예배 title, not under 파일, and returns focus to the title', async () => {
    setup();
    renderWithTitle();
    await userEvent.keyboard('{Control>}o{/Control}');
    expect(await screen.findByRole('menu', {name: '예배 선택'})).toBeDefined();
    const title = screen.getByRole('button', {name: '예배 순서'});
    expect(title.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(title);
    expect(useShow.getState().serviceId).toBeNull();
  });

  it('brings 준비 when no 예배 title is on screen and opens the picker there', async () => {
    setup();
    const onWorkspace = vi.fn();
    render(<MenuBar title="" onWorkspace={onWorkspace} />);
    await userEvent.keyboard('{Control>}o{/Control}');
    expect(onWorkspace).toHaveBeenCalledExactlyOnceWith('prep');
    expect(screen.queryByRole('menu', {name: '예배 선택'})).toBeNull();
  });

  it('keeps Open Service unavailable outside the app connection', async () => {
    render(<MenuBar title="" />);
    await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
    expect(
      screen
        .getByRole('menuitem', {name: /^예배 열기/})
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('opens 새 예배 after closing the menu and keeps the dialog until cancel', async () => {
    const {send} = setup();
    render(<MenuBar title="" />);
    await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
    await userEvent.click(screen.getByRole('menuitem', {name: '새 예배'}));
    expect(screen.queryByRole('menu', {name: '파일'})).toBeNull();
    expect(await screen.findByRole('dialog', {name: '새 예배'})).toBeDefined();
    expect(
      await screen.findByRole('treeitem', {name: titles.first}),
    ).toBeDefined();
    await userEvent.click(screen.getByRole('button', {name: '취소'}));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('disables importing and saving a template when no service is open', async () => {
    setup();
    render(<MenuBar title="" />);
    await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
    const save = screen.getByRole('menuitem', {
      name: '예배를 템플릿으로 저장…',
    });
    expect(
      shortcutCommands.find(command => command.id === 'service.saveAsTemplate')
        ?.name,
    ).toBe(save.textContent.replace('…', ''));
    expect(save.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(screen.getByRole('menuitem', {name: '가져오기'}));
    const item = screen.getByRole('menuitem', {name: '다른 예배…'});
    expect(item.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      (
        await hoverForTooltip(
          screen.getByRole('menuitem', {
            name: '다른 예배…',
          }),
        )
      )?.textContent,
    ).toBe('열린 예배가 없습니다.');
  });

  it.each([
    {source: 'file', name: '텍스트 파일'},
    {source: 'clipboard', name: '클립보드 텍스트'},
    {source: 'powerpoint-images', name: 'PowerPoint를 이미지로'},
  ])(
    'mounts the $source import entry and closes both menus',
    async ({source, name}) => {
      setup();
      const onImportText = vi.fn();
      render(
        <MenuBar
          title=""
          onImportText={onImportText}
          clipboardAvailable={async () => true}
        />,
      );
      await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
      await userEvent.click(screen.getByRole('menuitem', {name: '가져오기'}));
      const entry = screen.getByRole('menuitem', {
        name: new RegExp(`^${name}`),
      });
      if (source === 'file') {
        expect(entry.textContent).toContain('Ctrl Shift I');
      }
      await userEvent.click(entry);
      expect(onImportText).toHaveBeenCalledExactlyOnceWith(source);
      expect(screen.queryByRole('menu')).toBeNull();
    },
  );

  it('imports media into the library once while the request is pending', async () => {
    setup();
    let complete: (() => void) | undefined;
    const importMedia = vi.fn(
      () =>
        new Promise<{ok: true; value: []}>(resolve => {
          complete = () => resolve({ok: true, value: []});
        }),
    );
    const api = window.llp;
    if (!api) throw new Error('Missing API');
    window.llp = mockLlpApi({
      ...api,
      media: {...api.media, import: importMedia},
    });
    render(<MenuBar title="" />);
    const open = (): void => {
      fireEvent.click(screen.getByRole('menuitem', {name: '파일'}));
      fireEvent.click(screen.getByRole('menuitem', {name: '가져오기'}));
    };
    open();
    fireEvent.click(screen.getByRole('menuitem', {name: '미디어…'}));
    expect(screen.queryByRole('menu')).toBeNull();
    open();
    const row = screen.getByRole('menuitem', {name: '미디어…'});
    expect(row.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(row);
    expect(importMedia).toHaveBeenCalledExactlyOnceWith({
      source: {kind: 'dialog'},
      playlist: null,
    });
    complete?.();
    await waitFor(() => expect(row.getAttribute('aria-disabled')).toBeNull());
  });

  it('reports a refused media import through the shared notification callback', async () => {
    window.llp = mockLlpApi({
      media: {
        import: async () => ({
          ok: false,
          error: {reason: 'invalid', message: 'Invented refusal'},
        }),
      },
    });
    const onProblem = vi.fn();
    render(<MenuBar title="" onProblem={onProblem} />);
    await userEvent.click(screen.getByRole('menuitem', {name: '파일'}));
    await userEvent.click(screen.getByRole('menuitem', {name: '가져오기'}));
    await userEvent.click(screen.getByRole('menuitem', {name: '미디어…'}));
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({title: '미디어를 가져올 수 없습니다.'}),
      ),
    );
  });

  it.each(['파일', '도움말'])(
    'opens 환경설정 from %s with the same shortcut hint',
    async menuName => {
      const openPreferences = vi.fn();
      setup();
      window.llp = mockLlpApi({window: {openPreferences}});
      render(<MenuBar title="" />);
      await userEvent.click(screen.getByRole('menuitem', {name: menuName}));
      const menu = screen.getByRole('menu', {name: menuName});
      const entry = within(menu).getByRole('menuitem', {
        name: windowCommandLabels.preferences,
      });
      expect(entry.textContent).toBe('환경설정…Ctrl ,');
      if (menuName === '파일') {
        expect(within(menu).getAllByRole('menuitem').at(-1)).toBe(entry);
        expect(entry.previousElementSibling?.getAttribute('role')).toBe(
          'separator',
        );
      }
      await userEvent.click(entry);

      expect(openPreferences).toHaveBeenCalledOnce();
      expect(screen.queryByRole('menu', {name: menuName})).toBeNull();
    },
  );
});
