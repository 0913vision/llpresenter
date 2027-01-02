import {readFileSync} from 'node:fs';
import styles from '@renderer/features/preferences/pages/PluginsPage.module.css';
import {cleanup, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PluginsPage} from '@renderer/features/preferences/pages/PluginsPage';
import type {PluginState} from '@core/schema/plugins/state';

function renderPlugins(draft: 'a' | 'b' | 'c' = 'b'): void {
  const css = readFileSync(
    'src/renderer/src/features/preferences/pages/PluginsPage.module.css',
    'utf8',
  )
    .replaceAll('.empty', `.${styles.empty}`)
    .replaceAll('.actions', `.${styles.actions}`)
    .replaceAll('.details', `.${styles.details}`);
  render(
    <>
      <style>{css}</style>
      <PluginsPage draft={draft} />
    </>,
  );
}

function expectPageStart(element: HTMLElement): void {
  const margin = getComputedStyle(element).marginInlineStart;
  expect(Number.parseFloat(margin)).toBe(0);
}

afterEach(() => {
  cleanup();
  delete window.llp;
  localStorage.removeItem('llp.draft.plugins.developer');
});

it('shows the empty state with the folder and refresh actions', async () => {
  window.llp = mockLlpApi({
    plugins: {state: async () => ({entries: [], panel: null})},
  });
  renderPlugins();
  const empty = await screen.findByRole('status');
  expect(empty.textContent).toBe('플러그인 없음');
  expectPageStart(empty.parentElement ?? empty);
  expect(getComputedStyle(empty).paddingInline).toBe('0px');
  const refresh = screen.getByRole('button', {name: '새로 고침'});
  expectPageStart(refresh.parentElement ?? refresh);
  expect(
    screen.getByRole('button', {name: '플러그인 폴더 열기'}),
  ).toBeDefined();
  expect(screen.getByRole('button', {name: '새로 고침'})).toBeDefined();
});

it('shows exceptional states and icon actions in draft B', async () => {
  const state: PluginState = {
    entries: [
      {
        key: 1,
        name: 'Off',
        version: '1',
        description: 'Clock tools',
        enabled: false,
        available: true,
        status: 'off',
      },
      {key: 2, name: 'On', enabled: true, available: true, status: 'on'},
      {
        key: 3,
        name: 'Starting',
        enabled: true,
        available: true,
        status: 'starting',
      },
      {
        key: 4,
        name: 'Failed',
        enabled: true,
        available: true,
        status: 'problem',
        reason: 'Stopped',
        description: 'Failed tools',
      },
      {
        key: 5,
        name: 'Invalid',
        enabled: false,
        available: false,
        status: 'problem',
        reason: 'Bad manifest',
      },
    ],
    panel: null,
  };
  const command = vi.fn(async () => ({}));
  window.llp = mockLlpApi({plugins: {state: async () => state, command}});
  const user = userEvent.setup();
  renderPlugins();
  const description = await screen.findByText('Clock tools');
  const details = getComputedStyle(description);
  expect(details.wordBreak).toBe('keep-all');
  expect(details.overflowWrap).toBe('anywhere');
  const folder = screen.getByRole('button', {name: '플러그인 폴더 열기'});
  expectPageStart(folder.parentElement ?? folder);
  expect(screen.queryByText('플러그인 없음')).toBeNull();
  const [off, on, starting, failed, unavailable] =
    screen.getAllByRole('listitem');
  expect(off?.textContent).toBe('Off1Clock tools');
  expect(on?.textContent).toBe('On');
  expect(starting?.textContent).toBe('Starting시작 중');
  expect(failed?.textContent).toBe('Failed문제시작하지 못했습니다.');
  expect(screen.queryByText('Stopped')).toBeNull();
  expect(unavailable?.textContent).toBe('Invalid');
  if (!off || !failed) throw new Error('Missing plugin rows');
  const line = within(off).getByText('Off').parentElement;
  expect(line?.textContent).toBe('Off1');
  const restart = within(failed).getByRole('button', {name: '다시 시작'});
  expect(restart.parentElement).toBe(
    within(failed).getByText('문제').parentElement,
  );
  expect(screen.queryByRole('checkbox', {name: 'Invalid'})).toBeNull();
  await user.click(screen.getByText('Off', {exact: true}));
  expect(command).toHaveBeenLastCalledWith({
    kind: 'enable',
    key: 1,
    enabled: true,
  });
  await user.click(screen.getByRole('button', {name: '다시 시작'}));
  expect(command).toHaveBeenLastCalledWith({kind: 'restart', key: 4});
  await user.click(screen.getByRole('button', {name: '새로 고침'}));
  expect(command).toHaveBeenLastCalledWith({kind: 'refresh'});
  await user.click(screen.getByRole('button', {name: '플러그인 폴더 열기'}));
  expect(command).toHaveBeenLastCalledWith({kind: 'folder'});
});

it('remembers developer mode in A and hides its tools in C', async () => {
  window.llp = mockLlpApi({
    plugins: {state: async () => ({entries: [], panel: null})},
  });
  const user = userEvent.setup();
  renderPlugins('a');
  expect(screen.queryByRole('button', {name: '새로 고침'})).toBeNull();
  await user.click(screen.getByRole('checkbox', {name: '개발자 모드'}));
  cleanup();
  renderPlugins('a');
  expect(screen.getByRole('button', {name: '새로 고침'})).toBeDefined();
  cleanup();
  renderPlugins('c');
  expect(screen.queryByRole('button', {name: '새로 고침'})).toBeNull();
  expect(screen.queryByRole('checkbox', {name: '개발자 모드'})).toBeNull();
});
