import {useEffect, useImperativeHandle, type JSX} from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {LlpApi} from '@contracts/ipc/api';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import type {SettingsRequest} from '@contracts/ipc/window';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {ControlSession} from '@renderer/app/controlSession';
import {SettingsWindow} from '@renderer/app/SettingsWindow';
import type {PreferencesWindow} from '@renderer/app/PreferencesWindow';
import type {ScreensWindow} from '@renderer/app/ScreensWindow';

const mock = vi.hoisted(() => ({
  settle: vi.fn<() => Promise<boolean>>(),
  active: new Set<string>(),
  blur: vi.fn(),
}));
vi.mock('@renderer/app/PreferencesWindow', () => ({
  PreferencesWindow: (
    props: Parameters<typeof PreferencesWindow>[0],
  ): JSX.Element => {
    useImperativeHandle(props.viewRef, () => ({settle: mock.settle}), []);
    useEffect(() => {
      mock.active.add('preferences');
      return () => {
        mock.active.delete('preferences');
      };
    }, []);
    return (
      <main aria-label="preferences">
        <div role="listbox" aria-label="pages">
          <div role="option" aria-selected tabIndex={0}>
            preferences
          </div>
        </div>
        <input aria-label="draft" defaultValue="" />
        <button onClick={() => props.request && props.onReady(props.request)}>
          preferences ready
        </button>
        <span>{props.request?.page}</span>
        <span>{props.youtube?.state?.channel}</span>
        <span>{props.youtube?.categories?.[0]?.title}</span>
        <span>{props.youtube?.reason}</span>
      </main>
    );
  },
}));
vi.mock('@renderer/app/ScreensWindow', () => ({
  ScreensWindow: (props: Parameters<typeof ScreensWindow>[0]): JSX.Element => {
    useEffect(() => {
      mock.active.add('screens');
      return () => {
        mock.active.delete('screens');
      };
    }, []);
    return (
      <main aria-label="screens">
        <div role="listbox" aria-label="pages">
          <div role="option" aria-selected tabIndex={0}>
            screens
          </div>
        </div>
        <input aria-label="screen draft" onBlur={mock.blur} />
        <button onClick={props.onReady}>screens ready</button>
      </main>
    );
  },
}));

const general: SettingsRequest = {
  view: 'preferences',
  page: 'general',
  requestId: 1,
  preparing: true,
};
const screens: SettingsRequest = {
  view: 'screens',
  page: 'general',
  requestId: 2,
  preparing: false,
};
const shortcuts: SettingsRequest = {
  view: 'preferences',
  page: 'shortcuts',
  requestId: 3,
  preparing: false,
};

beforeEach(() => {
  mock.active.clear();
  mock.blur.mockClear();
  mock.settle.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  delete window.llp;
});

function mount(
  initial: Promise<SettingsRequest> = Promise.resolve(general),
  youtube?: Partial<LlpApi['youtube']>,
) {
  let push: (request: SettingsRequest) => void = () => undefined;
  const control = vi.fn();
  const begin = vi.fn(async () => true);
  const ready = vi.fn();
  const reject = vi.fn();
  const session = new ControlSession(undefined);
  const resume = vi.spyOn(session, 'resume');
  window.llp = mockLlpApi({
    youtube: youtube ?? {},
    window: {
      control,
      settingsRequest: () => initial,
      beginSettingsRequest: begin,
      settingsReady: ready,
      rejectSettingsRequest: reject,
      onSettingsRequest: listener => {
        push = listener;
        return () => undefined;
      },
    },
  });
  render(<SettingsWindow session={session} closeFlush={undefined} />);
  return {
    control,
    push: (value: SettingsRequest) => act(() => push(value)),
    begin,
    ready,
    reject,
    resume,
  };
}

describe('the shared settings renderer', () => {
  it('closes either settings view once on an unclaimed Escape from a focused row', async () => {
    const {control, push} = mount(Promise.resolve(shortcuts));
    for (const view of ['preferences', 'screens']) {
      if (view === 'screens') push(screens);
      const row = await screen.findByRole('option', {name: view});
      row.focus();
      const claim = (event: KeyboardEvent): void => event.preventDefault();
      document.addEventListener('keydown', claim, {once: true});
      fireEvent.keyDown(row, {key: 'Escape'});
      expect(control).not.toHaveBeenCalled();
      fireEvent.keyDown(row, {key: 'Escape'});
      expect(control).toHaveBeenCalledExactlyOnceWith('close');
      control.mockClear();
    }
  });

  it('resumes only on reopen, including a hidden request superseded before committing', async () => {
    const {push, resume} = mount();
    await screen.findByRole('main', {name: 'preferences'});
    push(screens);
    await screen.findByRole('main', {name: 'screens'});
    expect(resume).toHaveBeenCalledOnce();
    push(shortcuts);
    await screen.findByRole('main', {name: 'preferences'});
    expect(resume).toHaveBeenCalledOnce();
    push({...general, requestId: 4});
    push({...screens, requestId: 5});
    await screen.findByRole('main', {name: 'screens'});
    expect(resume).toHaveBeenCalledTimes(2);
  });
  it('preserves the inactive view DOM, suspends its effects and identifies readiness', async () => {
    const {push, ready, resume} = mount();
    await screen.findByRole('main', {name: 'preferences'});
    expect(resume).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', {name: 'draft'}), {
      target: {value: 'kept'},
    });
    fireEvent.click(screen.getByRole('button', {name: 'preferences ready'}));
    expect(ready).toHaveBeenLastCalledWith(general);
    push(screens);
    await screen.findByRole('main', {name: 'screens'});
    expect(resume).toHaveBeenCalledOnce();
    await waitFor(() => expect(mock.active).toEqual(new Set(['screens'])));
    fireEvent.click(screen.getByRole('button', {name: 'screens ready'}));
    expect(ready).toHaveBeenLastCalledWith(screens);
    screen.getByRole('textbox', {name: 'screen draft'}).focus();
    push(shortcuts);
    await screen.findByRole('main', {name: 'preferences'});
    await waitFor(() => expect(mock.active).toEqual(new Set(['preferences'])));
    expect(mock.blur).toHaveBeenCalledOnce();
    expect(screen.getByRole('textbox', {name: 'draft'})).toHaveProperty(
      'value',
      'kept',
    );
    fireEvent.click(screen.getByRole('button', {name: 'preferences ready'}));
    expect(ready).toHaveBeenLastCalledWith(shortcuts);
  });

  it('ignores a slow startup query after a pushed request', async () => {
    let release: (value: SettingsRequest) => void = () => undefined;
    const initial = new Promise<SettingsRequest>(resolve => {
      release = resolve;
    });
    const {push, begin} = mount(initial);
    push(shortcuts);
    await screen.findByText('shortcuts');
    await act(async () => release(general));
    expect(begin).toHaveBeenCalledExactlyOnceWith(shortcuts);
  });

  it('keeps preferences visible during draft settlement and discards superseded requests', async () => {
    const {push, begin, reject} = mount();
    await screen.findByRole('main', {name: 'preferences'});
    let release: (value: boolean) => void = () => undefined;
    mock.settle.mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve;
      }),
    );
    push(screens);
    expect(screen.getByRole('main', {name: 'preferences'})).toBeTruthy();
    expect(begin).toHaveBeenCalledExactlyOnceWith(general);
    push(shortcuts);
    await act(async () => release(false));
    await screen.findByText('shortcuts');
    expect(begin).not.toHaveBeenCalledWith(screens);
    expect(reject).not.toHaveBeenCalled();
    mock.settle.mockResolvedValueOnce(false);
    push({...screens, requestId: 4});
    await waitFor(() =>
      expect(reject).toHaveBeenCalledWith({...screens, requestId: 4}),
    );
    expect(screen.getByRole('main', {name: 'preferences'})).toBeTruthy();
  });
});

it('keeps the previous page until the YouTube account and choices are ready', async () => {
  const state: YoutubeState = {
    signedIn: true,
    channel: 'Channel',
    streams: [],
    health: 'noData',
  };
  const categories = Promise.withResolvers<YoutubeState>();
  const command = vi.fn<LlpApi['youtube']['command']>(async request => ({
    ok: true,
    state: request.kind === 'listCategories' ? await categories.promise : state,
  }));
  const {push, begin} = mount(Promise.resolve(general), {
    state: async () => state,
    command,
  });
  await screen.findByText('general');
  const youtube = {...shortcuts, page: 'youtube'} satisfies SettingsRequest;
  push(youtube);
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith({kind: 'listCategories'}),
  );
  expect(screen.queryByText('youtube')).toBeNull();
  expect(begin).not.toHaveBeenCalledWith(youtube);
  categories.resolve({
    ...state,
    categories: [{id: '22', title: '인물/블로그'}],
  });
  await screen.findByText('youtube');
  expect(screen.getByText('Channel')).toBeDefined();
  expect(screen.getByText('인물/블로그')).toBeDefined();
});

it('opens the YouTube page with the read failure when account data is unavailable', async () => {
  const {push} = mount(Promise.resolve(general), {
    state: async () => {
      throw new Error('unavailable');
    },
  });
  await screen.findByText('general');
  push({...shortcuts, page: 'youtube'});
  await screen.findByText('youtube');
  expect(screen.getByText('YouTube 상태를 불러올 수 없습니다.')).toBeDefined();
});
