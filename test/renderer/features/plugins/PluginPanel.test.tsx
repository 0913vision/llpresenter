import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {PluginState} from '@core/schema/plugins/state';
import type {ActionReply} from '@core/schema/plugins/messages';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PluginPanel} from '@renderer/features/plugins/PluginPanel';

const state: PluginState = {
  entries: [
    {key: 1, name: 'Panel', status: 'on', available: true, enabled: true},
  ],
  panel: {
    key: 1,
    rows: [
      {kind: 'heading', label: 'Options', id: 'heading'},
      {kind: 'value', label: 'Clock', id: 'clock', text: '12:00'},
      {kind: 'text', label: 'Name', id: 'text', value: 'Current'},
      {kind: 'secret', label: 'Password', id: 'secret', keep: true},
      {
        kind: 'number',
        label: 'Count',
        id: 'number',
        value: 1,
        min: 0,
        max: 10,
        step: 1,
      },
      {kind: 'toggle', label: 'Enabled', id: 'toggle', value: false},
      {
        kind: 'choice',
        label: 'Mode',
        id: 'choice',
        value: 'a',
        options: [
          {value: 'a', label: 'A'},
          {value: 'b', label: 'B'},
        ],
      },
      {
        kind: 'button',
        label: 'Run',
        id: 'run',
        confirm: 'Run now?',
        note: 'A note',
      },
      {kind: 'button', label: 'Disabled', id: 'disabled', disabled: 'Offline'},
    ],
  },
};

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  delete window.llp;
});

it('draws all row kinds and commits edits and choices', async () => {
  const command = vi.fn(async () => ({}));
  window.llp = mockLlpApi({plugins: {command}});
  const user = userEvent.setup();
  render(<PluginPanel state={state} />);
  const dialog = screen.getByRole('dialog', {name: 'Panel'});
  expect(within(dialog).getByText('Options')).toBeDefined();
  expect(within(dialog).getByText('12:00')).toBeDefined();
  const text = within(dialog).getByRole('textbox', {name: 'Name'});
  await user.clear(text);
  await user.type(text, 'New{Enter}');
  expect(command).toHaveBeenCalledWith({
    kind: 'action',
    key: 1,
    action: {id: 'text', value: 'New'},
  });
  const secret = within(dialog).getByLabelText('Password');
  expect(secret.getAttribute('type')).toBe('password');
  expect(secret).toHaveProperty('value', '');
  await user.type(secret, 'private');
  await user.tab();
  expect(secret).toHaveProperty('value', '');
  expect(command).toHaveBeenCalledWith({
    kind: 'action',
    key: 1,
    action: {id: 'secret', value: 'private'},
  });
  const number = within(dialog).getByLabelText('Count');
  await user.clear(number);
  await user.type(number, '4{Enter}');
  expect(command).toHaveBeenCalledWith({
    kind: 'action',
    key: 1,
    action: {id: 'number', value: 4},
  });
  await user.click(within(dialog).getByRole('switch', {name: 'Enabled'}));
  expect(command).toHaveBeenCalledWith({
    kind: 'action',
    key: 1,
    action: {id: 'toggle', value: true},
  });
  await user.click(within(dialog).getByRole('button', {name: 'Mode'}));
  await user.click(screen.getByRole('menuitemradio', {name: 'B'}));
  expect(command).toHaveBeenCalledWith({
    kind: 'action',
    key: 1,
    action: {id: 'choice', value: 'b'},
  });
  await user.click(within(dialog).getByRole('button', {name: 'Disabled'}));
  expect(command).toHaveBeenCalledTimes(5);
  fireEvent.keyDown(dialog, {key: 'Escape'});
  expect(command).toHaveBeenLastCalledWith({kind: 'close', key: 1});
});

it('asks before sending, waits for a reply, and renders errors under the row', async () => {
  const reply = Promise.withResolvers<ActionReply>();
  const command = vi.fn(() => reply.promise);
  window.llp = mockLlpApi({plugins: {command}});
  const user = userEvent.setup();
  render(<PluginPanel state={state} />);
  const run = screen.getByRole('button', {name: 'Run'});
  await user.click(run);
  expect(screen.getByRole('alertdialog', {name: 'Run now?'})).toBeDefined();
  await user.click(screen.getByRole('button', {name: '취소'}));
  expect(command).not.toHaveBeenCalled();
  await user.click(run);
  await user.click(screen.getByRole('button', {name: '확인'}));
  expect(run.getAttribute('aria-busy')).toBe('true');
  expect(command).toHaveBeenCalledExactlyOnceWith({
    kind: 'action',
    key: 1,
    action: {id: 'run'},
  });
  await user.click(run);
  expect(command).toHaveBeenCalledOnce();
  await act(async () =>
    reply.resolve({error: '플러그인이 응답하지 않습니다.'}),
  );
  expect(screen.getByRole('alert').textContent).toBe(
    '플러그인이 응답하지 않습니다.',
  );
  expect(run.getAttribute('aria-busy')).toBeNull();
});

it('shows the problem in an already-open panel', () => {
  render(
    <PluginPanel
      state={{
        ...state,
        entries: [
          {
            key: 1,
            name: 'Panel',
            status: 'problem',
            available: true,
            enabled: true,
            reason: 'Stopped',
          },
        ],
      }}
    />,
  );
  expect(screen.getByRole('status').textContent).toBe('Stopped');
  expect(screen.queryByText('Options')).toBeNull();
});

it('shows a failed request under the row and logs its cause', async () => {
  const command = vi.fn(async () => {
    throw new Error('channel closed');
  });
  const write = vi.fn();
  window.llp = mockLlpApi({plugins: {command}, log: {write}});
  const user = userEvent.setup();
  render(<PluginPanel state={state} />);
  const toggle = screen.getByRole('switch', {name: 'Enabled'});
  await user.click(toggle);
  expect((await screen.findByRole('alert')).textContent).toBe(
    '플러그인 작업에 실패했습니다.',
  );
  expect(toggle.closest('[aria-busy="true"]')).toBeNull();
  expect(write).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      level: 'error',
      message: 'Could not run the plugin command action',
    }),
  );
  expect(JSON.stringify(write.mock.calls[0])).toContain('channel closed');
});
