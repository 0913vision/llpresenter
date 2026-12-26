import {cleanup, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PluginsPage} from '@renderer/features/preferences/pages/PluginsPage';
import type {PluginState} from '@core/schema/plugins/state';

afterEach(() => {
  cleanup();
  delete window.llp;
});

it('shows the empty state with the folder and refresh actions', async () => {
  window.llp = mockLlpApi({
    plugins: {state: async () => ({entries: [], panel: null})},
  });
  render(<PluginsPage />);
  expect((await screen.findByRole('status')).textContent).toBe('플러그인 없음');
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
  render(<PluginsPage />);
  expect(await screen.findByText('Clock tools')).toBeDefined();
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
