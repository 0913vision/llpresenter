import {act, cleanup, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import {emptyLiveState} from '@core/schema/live/live';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {useLive} from '@renderer/session/live';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {Toolbar} from '@renderer/app/shell/toolbar/Toolbar';
import {commandBindingStore} from '@renderer/ui/keys/commandBindings';
import {renderWithScreenSummaries as render} from '@fixtures/renderer/platform/screenSummaries';
import {ScreenSummariesContext} from '@renderer/platform/screens/ScreenSummaries';
import type {ScreenSummary} from '@renderer/platform/screens/screenSummary';
import {MAIN_SCREEN, STAGE_SCREEN} from '@fixtures/core/screenIds';

function installApi(send: (command: LiveCommand) => void): void {
  window.llp = mockLlpApi({
    live: {
      get: async () => emptyLiveState(),
      send,
      subscribe: () => () => undefined,
    },
  });
}

afterEach(() => {
  resetTooltips();
  cleanup();
  useLive.setState({state: null});
  delete window.llp;
  vi.unstubAllGlobals();
  commandBindingStore.set({});
});

it('shows the workspace shortcut in a tab tooltip and follows saved keys', async () => {
  render(<Toolbar sizeClass="narrow" workspace="show" onWorkspace={vi.fn()} />);
  const library = screen.getByRole('tab', {name: '라이브러리'});
  expect((await hoverForTooltip(library))?.textContent).toBe(
    '라이브러리Ctrl 3',
  );
  expect(library.getAttribute('aria-keyshortcuts')).toBe('Control+3');
  act(() =>
    commandBindingStore.set({'workspace.library': [{code: 'F8', mods: []}]}),
  );
  expect(screen.getByRole('tooltip').textContent).toBe('라이브러리F8');
});

const manyScreens: readonly ScreenSummary[] = Array.from(
  {length: 8},
  (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    icon: 'mplay',
    toolbarLabel: `아주 긴 검증용 화면 이름 ${index + 1}을 끝까지 확인합니다`,
    statusLabel: `아주 긴 검증용 화면 이름 ${index + 1}을 끝까지 확인합니다`,
    target: '창',
    targetKind: 'window',
    chroma: false,
  }),
);

describe('saved output overflow', () => {
  it('keeps three inline outputs at 1280 and exposes all additional long names with live toggles', async () => {
    vi.stubGlobal('innerWidth', 1280);
    const send = vi.fn();
    installApi(send);
    render(
      <ScreenSummariesContext value={manyScreens}>
        <Toolbar sizeClass="narrow" workspace="show" onWorkspace={vi.fn()} />
      </ScreenSummariesContext>,
    );
    const group = screen.getByRole('group', {name: '화면 출력'});
    const last = manyScreens[7];
    if (last === undefined) throw new Error('Missing fixture screen');
    expect(within(group).getAllByRole('button')).toHaveLength(4);
    expect(
      within(group).queryByRole('button', {name: last.toolbarLabel}),
    ).toBeNull();
    await userEvent.click(
      within(group).getByRole('button', {name: '다른 화면'}),
    );
    const menu = screen.getByRole('menu', {name: '다른 화면 출력'});
    expect(
      within(menu)
        .getAllByRole('menuitemcheckbox')
        .map(item => item.textContent),
    ).toEqual(manyScreens.slice(3).map(item => item.statusLabel));
    await userEvent.click(
      within(menu).getByRole('menuitemcheckbox', {name: last.statusLabel}),
    );
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'output.toggle',
      screenId: last.id,
    });
    act(() =>
      useLive.setState({
        state: {...emptyLiveState(), outputs: {[last.id]: true}},
      }),
    );
    await userEvent.click(
      within(group).getByRole('button', {name: '다른 화면'}),
    );
    const checked = screen.getByRole('menuitemcheckbox', {
      name: last.statusLabel,
    });
    expect(checked.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(checked);
    expect(send).toHaveBeenLastCalledWith({
      type: 'output.toggle',
      screenId: last.id,
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('combobox', {name: '검색'})).toBeTruthy();
  });

  it('removes the open overflow when its last hidden choices disappear', async () => {
    const content = (screens: readonly ScreenSummary[]) => (
      <ScreenSummariesContext value={screens}>
        <Toolbar sizeClass="narrow" workspace="show" onWorkspace={vi.fn()} />
      </ScreenSummariesContext>
    );
    const view = render(content(manyScreens));
    await userEvent.click(screen.getByRole('button', {name: '다른 화면'}));
    expect(screen.getByRole('menu', {name: '다른 화면 출력'})).toBeTruthy();
    view.rerender(content(manyScreens.slice(0, 2)));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('button', {name: '다른 화면'})).toBeNull();
    expect(
      within(screen.getByRole('group', {name: '화면 출력'})).getAllByRole(
        'button',
      ),
    ).toHaveLength(2);
  });
});

describe('Toolbar', () => {
  it('marks the current workspace tab and reports clicks on the others', async () => {
    const onWorkspace = vi.fn();
    render(
      <Toolbar sizeClass="normal" workspace="show" onWorkspace={onWorkspace} />,
    );
    const tabs = screen.getAllByRole('tab');
    expect(
      tabs.map(tab => [tab.textContent, tab.getAttribute('aria-selected')]),
    ).toEqual([
      ['진행', 'true'],
      ['준비', 'false'],
      ['라이브러리', 'false'],
      ['테마', 'false'],
    ]);
    await userEvent.click(screen.getByRole('tab', {name: '준비'}));
    expect(onWorkspace).toHaveBeenCalledWith('prep');
    await userEvent.click(screen.getByRole('tab', {name: '라이브러리'}));
    expect(onWorkspace).toHaveBeenCalledWith('library');
  });

  it('asks main to turn an output the other way on every press, also two quick ones before the screens answer', async () => {
    const send = vi.fn();
    installApi(send);
    render(
      <Toolbar sizeClass="normal" workspace="show" onWorkspace={() => {}} />,
    );
    const button = screen.getByRole('button', {name: '무대 화면'});
    await userEvent.click(button);
    await userEvent.click(button);
    expect(send.mock.calls).toEqual([
      [{type: 'output.toggle', screenId: STAGE_SCREEN}],
      [{type: 'output.toggle', screenId: STAGE_SCREEN}],
    ]);
  });

  it('shows an output as on when the live state says so', () => {
    useLive.setState({
      state: {...emptyLiveState(), outputs: {[MAIN_SCREEN]: true}},
    });
    render(
      <Toolbar sizeClass="narrow" workspace="show" onWorkspace={() => {}} />,
    );
    const main = screen.getByRole('button', {name: '회중 화면'});
    expect(main.getAttribute('aria-pressed')).toBe('true');
    expect(main.getAttribute('data-state')).toBe('live');
  });
});

describe('Toolbar design system parts', () => {
  it.each(['normal', 'narrow'] as const)(
    'uses no native title tooltip in the %s form',
    sizeClass => {
      render(
        <Toolbar
          sizeClass={sizeClass}
          workspace="show"
          onWorkspace={() => {}}
        />,
      );
      expect(document.querySelectorAll('[title]')).toHaveLength(0);
    },
  );

  it('says what an output click does in its tooltip', async () => {
    render(
      <Toolbar sizeClass="normal" workspace="show" onWorkspace={() => {}} />,
    );
    const stage = screen.getByRole('button', {name: '무대 화면'});
    expect((await hoverForTooltip(stage))?.textContent).toBe(
      '무대 화면 출력 켜기 (창)',
    );
  });
});

it('shows the clock before the output group only when selected', () => {
  const view = render(
    <Toolbar sizeClass="narrow" workspace="show" onWorkspace={vi.fn()} />,
  );
  expect(view.container.querySelector('time')).toBeTruthy();
  view.rerender(
    <Toolbar
      sizeClass="narrow"
      workspace="show"
      onWorkspace={vi.fn()}
      showClock={false}
    />,
  );
  expect(view.container.querySelector('time')).toBeNull();
});
