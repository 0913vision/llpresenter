import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {PluginState, PluginUiDelivery} from '@core/schema/plugins/state';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {PluginWindow} from '@renderer/features/plugins/PluginWindow';

const entry = {
  key: 1,
  id: 'clock',
  name: 'Clock',
  status: 'on',
  available: true,
  enabled: true,
  ui: {page: 'ui/index.html', width: 620, height: 400},
} as const;
const state: PluginState = {
  entries: [entry],
  panel: {key: 1, session: 1},
};

function mount(overrides: Parameters<typeof mockLlpApi>[0] = {}) {
  let update: ((value: PluginState) => void) | undefined;
  window.llp = mockLlpApi({
    ...overrides,
    plugins: {
      state: async () => state,
      subscribe: listener => {
        update = listener;
        return () => {
          update = undefined;
        };
      },
      ...overrides.plugins,
    },
  });
  const mounted = render(<PluginWindow />);
  return {
    ...mounted,
    push: (value: PluginState) => act(() => update?.(value)),
  };
}
afterEach(() => {
  cleanup();
  delete window.llp;
});

it('draws the sandboxed page at its manifest size and reports when it loads', async () => {
  const command = vi.fn(async () => ({}));
  mount({plugins: {command}});
  const frame = await screen.findByLabelText('Clock', {selector: 'iframe'});
  expect(frame.getAttribute('title')).toBeNull();
  expect(frame.getAttribute('src')).toBe('llp-plugin://clock/ui/index.html');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
  expect(frame.getAttribute('width')).toBe('620');
  expect(frame.getAttribute('height')).toBe('400');
  fireEvent.load(frame);
  expect(command).toHaveBeenCalledWith({kind: 'frame-ready', session: 1});
});

it('ignores other windows and validates messages from the page', async () => {
  const command = vi.fn(async () => ({}));
  const write = vi.fn();
  mount({plugins: {command}, log: {write}});
  await screen.findByLabelText('Clock', {selector: 'iframe'});
  const frame = document.querySelector('iframe');
  if (!frame?.contentWindow) throw new Error('Missing frame window');
  const message = {llp: 2, data: 'echo'};
  window.dispatchEvent(
    new MessageEvent('message', {
      source: window,
      origin: 'null',
      data: message,
    }),
  );
  expect(command).not.toHaveBeenCalled();
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      origin: 'null',
      data: {llp: 1},
    }),
  );
  expect(command).not.toHaveBeenCalled();
  expect(write).toHaveBeenCalledTimes(1);
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      origin: 'null',
      data: message,
    }),
  );
  expect(command).toHaveBeenCalledExactlyOnceWith({
    kind: 'ui',
    session: 1,
    message,
  });
});

it('shows a status while starting and on failure and remounts the page on restart', async () => {
  const {push} = mount();
  const first = await screen.findByLabelText('Clock', {selector: 'iframe'});
  push({...state, entries: [{...entry, status: 'problem', reason: 'Stopped'}]});
  expect(screen.getByRole('status').textContent).toBe('문제 Stopped');
  expect(screen.queryByLabelText('Clock', {selector: 'iframe'})).toBeNull();
  push({...state, entries: [{...entry, status: 'starting'}]});
  expect(screen.getByRole('status').textContent).toBe(
    '플러그인을 시작하는 중입니다.',
  );
  push({...state, panel: {key: 1, session: 2}});
  expect(screen.getByLabelText('Clock', {selector: 'iframe'})).not.toBe(first);
});

it('passes process messages only to the matching frame session', async () => {
  let deliver: ((value: PluginUiDelivery) => void) | undefined;
  const unsubscribe = vi.fn();
  const {unmount} = mount({
    plugins: {
      subscribeUi: listen => {
        deliver = listen;
        return unsubscribe;
      },
    },
  });
  await screen.findByLabelText('Clock', {selector: 'iframe'});
  const frame = document.querySelector('iframe');
  if (!frame?.contentWindow) throw new Error('Missing frame window');
  const post = vi.spyOn(frame.contentWindow, 'postMessage');
  const message = {llp: 2, data: 'echo'} as const;
  deliver?.({session: 2, message});
  expect(post).not.toHaveBeenCalled();
  deliver?.({session: 1, message});
  expect(post).toHaveBeenCalledExactlyOnceWith(message, '*');
  unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('renders the plugin title and a close button in a standalone page', async () => {
  const command = vi.fn(async () => ({}));
  mount({plugins: {command}});
  await screen.findByRole('main', {name: 'Clock'});
  expect(document.title).toBe('Clock');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: '닫기'}));
  expect(command).toHaveBeenCalledExactlyOnceWith({kind: 'close', key: 1});
});
