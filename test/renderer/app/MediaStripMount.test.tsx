import {mediaBinToggle} from '@fixtures/renderer/features/media/mediaTesting';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {emptyLiveState} from '@core/schema/live/live';
import type {UiState} from '@core/schema/app/uiState';
import type {MediaImportProgress} from '@core/schema/media/mediaEdit';
import {createMediaId} from '@core/schema/common/ids';
import {editorFixture} from '@fixtures/renderer/features/songs/editorFixture';
import {createMemoryColumnWidthStore} from '@renderer/app/shell/columns/columnWidthStore';
import {useLive} from '@renderer/session/live';
import {applyService} from '@renderer/session/show/show';
import {App} from '@renderer/app/App';
import {ControlSession} from '@renderer/app/controlSession';

vi.mock('@renderer/rendering/outputRenderer', () => ({
  OutputRenderer: class {
    ready = () => true;
    revealIncomplete = () => undefined;
    render = vi.fn();
    dispose = vi.fn();
  },
}));

const sessions: ControlSession[] = [];
function setup(width = 1920, height = 1080, uiState: UiState = {}) {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  const {api} = editorFixture();
  const send = vi.spyOn(api.live, 'send');
  const save = vi.spyOn(api.ui, 'setRememberedView');
  window.llp = api;
  const session = new ControlSession(api);
  sessions.push(session);
  return {
    api,
    send,
    save,
    mount: () =>
      render(
        <App
          session={session}
          columnWidthStore={createMemoryColumnWidthStore()}
          uiState={uiState}
        />,
      ),
  };
}

beforeEach(() => {
  applyService(null);
  useLive.setState({state: emptyLiveState()});
});

afterEach(async () => {
  cleanup();
  for (const session of sessions.splice(0)) session.dispose();
  delete window.llp;
  useLive.setState({state: null});
});

it('releases workspace media feeds while retaining audio shortcut state until app unmount', async () => {
  const {api, send, mount} = setup();
  const stopMedia = vi.fn();
  const stopCopies = vi.fn();
  const subscribe = vi.spyOn(api.media, 'subscribe').mockReturnValue(stopMedia);
  const previewProgress = vi.spyOn(api.live, 'subscribeMediaProgress');
  vi.spyOn(api.media, 'subscribeImports').mockReturnValue(stopCopies);
  const {unmount} = mount();
  await userEvent.click(mediaBinToggle());
  await screen.findByRole('region', {name: '미디어'});
  await userEvent.click(mediaBinToggle());
  expect(screen.queryByRole('region', {name: '미디어'})).toBeNull();
  expect(stopMedia).not.toHaveBeenCalled();
  expect(stopCopies).not.toHaveBeenCalled();
  await userEvent.click(mediaBinToggle());
  await screen.findByRole('region', {name: '미디어'});
  expect(subscribe.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(previewProgress).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('tab', {name: '테마'}));
  expect(stopMedia).toHaveBeenCalled();
  expect(stopCopies).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  unmount();
  // NOTE(0913vision): The picture cache keeps an application-wide subscription.
  expect(stopMedia).toHaveBeenCalledTimes(subscribe.mock.calls.length - 1);
});

it('finishes an import and opens prep after its media panel is collapsed', async () => {
  const {api, mount} = setup();
  const listeners = new Set<(progress: MediaImportProgress) => void>();
  vi.spyOn(api.media, 'subscribeImports').mockImplementation(listener => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  const queued: MediaImportProgress = {
    mediaId: createMediaId('00000000-0000-4000-8000-000000000001'),
    fileName: 'Invented.png',
    phase: 'queued',
    percent: 0,
  };
  vi.spyOn(api.media, 'import').mockResolvedValue({ok: true, value: [queued]});
  mount();
  await userEvent.click(mediaBinToggle());
  const media = await screen.findByRole('region', {name: '미디어 보관함'});
  const [button] = within(media).getAllByRole('button', {name: '가져오기…'});
  if (button === undefined) throw new Error('Media import button is missing');
  await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
  await userEvent.click(button);
  expect(
    document.querySelector('main')?.getAttribute('data-workspace-layout'),
  ).toBe('show');
  await userEvent.click(mediaBinToggle());
  expect(screen.queryByRole('region', {name: '미디어'})).toBeNull();
  act(() => {
    for (const listener of listeners) {
      listener({...queued, phase: 'complete', percent: 100});
    }
  });
  expect(
    document.querySelector('main')?.getAttribute('data-workspace-layout'),
  ).toBe('prep');
});
