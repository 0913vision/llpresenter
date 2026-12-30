import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import userEvent from '@testing-library/user-event';
import {parseSettingsDocument} from '@core/schema/app/settingsDocuments';
import {parseMacroId} from '@core/schema/common/ids';
import {MacroView} from '@renderer/features/tools/macros/MacroView';

const parsed = parseSettingsDocument({
  name: 'macros',
  revision: 1,
  access: 'editable',
  value: {
    format: 'llsettings.macros',
    schemaVersion: 1,
    macros: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        name: '시작',
        icon: 'star',
        color: 'teal',
        actions: [],
        runOnStartup: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        name: '마침',
        icon: 'star',
        color: 'rose',
        actions: [{kind: 'clearAll'}],
      },
    ],
    collections: [
      {
        id: '00000000-0000-4000-8000-000000000003',
        name: '주일',
        macroIds: ['00000000-0000-4000-8000-000000000002'],
      },
    ],
  },
});
if (!parsed.ok || parsed.value.name !== 'macros') {
  throw new Error('Invalid fixture');
}
const {macros, collections} = parsed.value.value;
const first = macros[0];
const second = macros[1];
const group = collections[0];
if (!first || !second || !group) throw new Error('Missing fixture');
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(['grid', 'list'] as const)(
  'shows the same empty text for all macros and an empty collection in %s mode',
  mode => {
    const view = {
      collections: [{...group, macroIds: []}],
      mode,
      onCollection: vi.fn(),
      onMode: vi.fn(),
      onRun: vi.fn(),
      onMenu: vi.fn(),
    };
    const {rerender} = render(
      <MacroView {...view} macros={[]} collectionId={undefined} />,
    );
    expect(screen.getByText('매크로 없음')).toBeDefined();
    rerender(<MacroView {...view} macros={macros} collectionId={group.id} />);
    expect(screen.getByText('매크로 없음')).toBeDefined();
    rerender(<MacroView {...view} macros={macros} collectionId={undefined} />);
    expect(screen.queryByText('매크로 없음')).toBeNull();
  },
);

it.each(['grid', 'list'] as const)(
  'tabs through one macro and moves to both ends in %s mode',
  async mode => {
    const third = parseMacroId('00000000-0000-4000-8000-000000000004');
    if (!third.ok) throw new Error('Invalid macro ID');
    const run = vi.fn();
    render(
      <MacroView
        macros={[first, second, {...second, id: third.value, name: '끝'}]}
        collections={collections}
        collectionId={undefined}
        mode={mode}
        onCollection={vi.fn()}
        onMode={vi.fn()}
        onRun={run}
        onMenu={vi.fn()}
        onNew={vi.fn()}
      />,
    );
    const list = screen.getByRole('listbox', {name: '매크로'});
    const options = within(list).getAllByRole('option');
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('매크로 모음'));
    await user.tab();
    expect(document.activeElement).toBe(options[0]);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(options[2]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(options[0]);
    await user.tab();
    expect(list.contains(document.activeElement)).toBe(false);
    await user.tab({shift: true});
    expect(document.activeElement).toBe(options[0]);
    expect(run).not.toHaveBeenCalled();
  },
);

it('moves keyboard focus without running and activates the chosen macro', () => {
  const run = vi.fn();
  const menu = vi.fn();
  const add = vi.fn();
  render(
    <MacroView
      macros={macros}
      collections={collections}
      collectionId={undefined}
      mode="grid"
      lastRunId={first.id}
      onCollection={() => undefined}
      onMode={() => undefined}
      onRun={run}
      onMenu={menu}
      onNew={add}
    />,
  );
  const list = screen.getByRole('listbox', {name: '매크로'});
  const start = within(list).getByRole('option', {name: /시작/});
  const end = within(list).getByRole('option', {name: '마침'});
  expect(start.getAttribute('data-state')).toBe('last-run');
  start.focus();
  fireEvent.keyDown(start, {key: 'ArrowRight'});
  expect(document.activeElement).toBe(end);
  expect(run).not.toHaveBeenCalled();
  fireEvent.keyDown(end, {key: 'Enter'});
  expect(run).toHaveBeenCalledExactlyOnceWith(second);
  fireEvent.keyDown(end, {key: 'ContextMenu'});
  expect(menu).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', {name: '새 매크로…'}));
  expect(add).toHaveBeenCalledOnce();
});

it('shows the chosen collection in list mode with its action count', () => {
  const run = vi.fn();
  const collection = vi.fn();
  const mode = vi.fn();
  render(
    <MacroView
      macros={macros}
      collections={collections}
      collectionId={group.id}
      mode="list"
      selectedId={second.id}
      onCollection={collection}
      onMode={mode}
      onRun={run}
      onMenu={() => undefined}
      onNew={() => undefined}
    />,
  );
  expect(screen.getByText('1개')).toBeDefined();
  const add = screen.getByRole('button', {name: '새 매크로…'});
  expect(add.closest('footer')).not.toBeNull();
  expect(screen.queryByRole('option', {name: '새 매크로'})).toBeNull();
  expect(screen.queryByRole('option', {name: /시작/})).toBeNull();
  const row = screen.getByRole('option', {name: '마침'});
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(row.textContent).toContain('동작 1개');
  fireEvent.click(row);
  expect(run).toHaveBeenCalledExactlyOnceWith(second);
  fireEvent.click(screen.getByRole('button', {name: '격자 보기'}));
  expect(mode).toHaveBeenCalledWith('grid');
  fireEvent.click(screen.getByRole('button', {name: '매크로 모음'}));
  fireEvent.click(
    within(screen.getByRole('dialog', {name: '매크로 모음'})).getByRole(
      'option',
      {name: '모든 매크로'},
    ),
  );
  expect(collection).toHaveBeenCalledWith(undefined);
});
