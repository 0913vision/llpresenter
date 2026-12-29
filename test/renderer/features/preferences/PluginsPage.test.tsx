import {readFileSync} from 'node:fs';
import styles from '@renderer/features/preferences/pages/PluginsPage.module.css';
import {cleanup, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PluginsPage} from '@renderer/features/preferences/pages/PluginsPage';
import type {PluginState} from '@core/schema/plugins/state';

function renderPlugins(): void {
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
      <PluginsPage />
    </>,
  );
}

function expectControlColumn(element: HTMLElement): void {
  expect(getComputedStyle(element).marginInlineStart).toBe(
    'var(--property-control-start)',
  );
}

afterEach(() => {
  cleanup();
  delete window.llp;
});

it('shows the empty state with the folder and refresh actions', async () => {
  window.llp = mockLlpApi({
    plugins: {state: async () => ({entries: [], panel: null})},
  });
  renderPlugins();
  const empty = await screen.findByRole('status');
  expect(empty.textContent).toBe('플러그인 없음');
  expectControlColumn(empty.parentElement ?? empty);
  expect(getComputedStyle(empty).paddingInline).toBe('0px');
  const refresh = screen.getByRole('button', {name: '새로 고침'});
  expectControlColumn(refresh.parentElement ?? refresh);
  expect(
    screen.getByRole('button', {name: '플러그인 폴더 열기'}),
  ).toBeDefined();
  expect(screen.getByRole('button', {name: '새로 고침'})).toBeDefined();
});

it('shows all states with the version, description, and available actions', async () => {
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
  const details = getComputedStyle(description.parentElement ?? description);
  expect(details.wordBreak).toBe('keep-all');
  expect(details.overflowWrap).toBe('anywhere');
  const folder = screen.getByRole('button', {name: '플러그인 폴더 열기'});
  expectControlColumn(folder.parentElement ?? folder);
  expect(screen.queryByText('플러그인 없음')).toBeNull();
  expect(screen.getByText('1')).toBeDefined();
  expect(screen.getByText('꺼짐')).toBeDefined();
  expect(screen.getByText('켜짐')).toBeDefined();
  expect(screen.getByText('시작 중')).toBeDefined();
  expect(screen.getAllByText('문제')).toHaveLength(2);
  expect(screen.getByText('Bad manifest')).toBeDefined();
  const invalid = screen.getByRole('checkbox', {name: 'Invalid'});
  expect(invalid.getAttribute('aria-disabled')).toBe('true');
  await user.click(invalid);
  expect(command).not.toHaveBeenCalled();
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
