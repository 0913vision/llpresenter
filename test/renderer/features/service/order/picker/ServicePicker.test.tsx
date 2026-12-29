import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {createServiceId} from '@core/schema/common/ids';
import type {ShowService} from '@core/schema/services/showService';
import type {
  ServiceOpenRequest,
  ServiceOpenResult,
} from '@core/schema/services/serviceOpen';
import {emptyLiveState} from '@core/schema/live/live';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {runningWork} from '@renderer/platform/runningWork';
import {applyService} from '@renderer/session/show/show';
import {useLive} from '@renderer/session/live';
import {ServiceOrderHeader} from '@renderer/features/service/order/picker/ServiceOrderHeader';
import {useShow} from '@renderer/session/show/showStore';
import {NAME_LIMIT} from '@core/schema/common/primitives';

import {requestServicePicker} from '@renderer/features/service/order/picker/servicePickerRequests';
import {installMenuTestHooks} from '@fixtures/renderer/ui/menuTesting';

installMenuTestHooks();

const first = createServiceId('00000000-0000-4000-8000-000000000001');
const second = createServiceId('00000000-0000-4000-8000-000000000002');
const third = createServiceId('00000000-0000-4000-8000-000000000003');
const entries: readonly ServiceEntry[] = [
  {id: third, name: '수요 예배', access: 'readOnly'},
  {id: first, name: '주일 예배', access: 'editable'},
  {id: second, name: '저녁 예배', access: 'editable'},
];
function projection(id: string = first): ShowService {
  return {
    id,
    revision: 1,
    name: entries.find(entry => entry.id === id)?.name ?? '',
    readOnly: entries.find(entry => entry.id === id)?.access === 'readOnly',
    rows: [],
    tiles: {},
  };
}
function setup(restoreFocus?: (previousFocus: HTMLElement | null) => void) {
  applyService(null);
  applyService(projection());
  const live = emptyLiveState();
  useLive.setState({state: live, lastStartedItemId: null});
  let push: (entries: readonly ServiceEntry[]) => void = () => undefined;
  const stopList = vi.fn();
  const send = vi.fn();
  const api = mockLlpApi({
    live: {send},
    services: {
      list: () => Promise.resolve(entries),
      subscribeList: listener => {
        push = listener;
        return stopList;
      },
    },
    service: {
      open: vi.fn(({serviceId}: ServiceOpenRequest) =>
        Promise.resolve<ServiceOpenResult>({
          ok: true,
          value: projection(serviceId),
        }),
      ),
    },
  });
  window.llp = api;
  const onProblem = vi.fn();
  const view = render(
    <ServiceOrderHeader onProblem={onProblem} restoreFocus={restoreFocus} />,
  );
  return {
    api,
    view,
    live,
    send,
    stopList,
    onProblem,
    user: userEvent.setup(),
    push: (value: readonly ServiceEntry[]) => push(value),
  };
}
async function openMenu(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(screen.getByRole('button', {name: '주일 예배'}));
  await screen.findAllByRole('menuitemradio');
}
afterEach(() => {
  for (const entry of runningWork.getSnapshot()) {
    runningWork.acknowledge(entry.id);
  }
  delete window.llp;
  applyService(null);
});

describe('service picker', () => {
  it('returns to the control that opened the picker by shortcut', async () => {
    const restoreFocus = vi.fn((previous: HTMLElement | null) =>
      previous?.focus(),
    );
    const {user} = setup(restoreFocus);
    render(<button>Prior row</button>);
    const prior = screen.getByText('Prior row');
    prior.focus();
    act(() => requestServicePicker());
    await screen.findByRole('combobox');
    await user.keyboard('{Escape}');
    expect(restoreFocus).toHaveBeenCalledExactlyOnceWith(prior);
    expect(document.activeElement).toBe(prior);
  });

  it('returns to the title after a mouse click', async () => {
    const restoreFocus = vi.fn();
    const {user} = setup(restoreFocus);
    render(<button>Prior row</button>);
    screen.getByText('Prior row').focus();
    await openMenu(user);
    await user.keyboard('{Escape}');
    expect(restoreFocus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '주일 예배'}),
    );
  });

  it('waits for the list before showing the picker', async () => {
    const {api, user} = setup();
    let answer: (value: readonly ServiceEntry[]) => void = () => undefined;
    vi.spyOn(api.services, 'list').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          answer = resolve;
        }),
    );
    await user.click(
      screen.getByRole('button', {name: entries[1]?.name ?? ''}),
    );
    expect(screen.queryByRole('menu')).toBeNull();
    await act(async () => {
      answer(entries);
    });
    expect(await screen.findAllByRole('menuitemradio')).toHaveLength(3);
  });

  it('sorts by name, checks the current service, filters names, and restores focus on Esc', async () => {
    const {user, stopList} = setup();
    await user.tab();
    await user.keyboard('{ArrowDown}');
    await screen.findAllByRole('menuitemradio');
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
    const rows = screen.getAllByRole('menuitemradio');
    expect(rows[0]?.textContent).toContain('수요 예배');
    expect(rows[1]?.textContent).toContain('저녁 예배');
    expect(rows[2]?.getAttribute('aria-checked')).toBe('true');
    await user.type(screen.getByRole('combobox'), '저녁');
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '주일 예배'}),
    );
    expect(stopList).toHaveBeenCalledOnce();
  });

  it('edits the open service in its heading from 이름 바꾸기, stopping at the longest name a 예배 file takes', async () => {
    const {user} = setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', {name: '이름 바꾸기'}));
    const field = await screen.findByRole('textbox', {name: '예배 이름'});
    expect(screen.queryByRole('menu')).toBeNull();
    expect(field).toHaveProperty('value', '주일 예배');
    expect(field).toHaveProperty('maxLength', NAME_LIMIT);
    await user.keyboard('{Delete}{ArrowDown} {F1}');
    expect(document.activeElement).toBe(field);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', {name: '예배 이름'})).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', {name: '주일 예배'}),
      ),
    );
  });

  it('opens the filtered service on Enter without starting a rename', async () => {
    const {api, user} = setup();
    await openMenu(user);
    const search = screen.getByRole('combobox');
    await user.type(search, '저녁');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(api.service.open).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('textbox')).toBeNull();
    await waitFor(() =>
      expect(api.service.open).toHaveBeenCalledWith({serviceId: second}),
    );
  });

  it('chooses the pointed service on Enter from its row without a rename', async () => {
    const {api, user} = setup();
    await openMenu(user);
    await user.keyboard('{ArrowDown}');
    const row = screen.getByRole('menuitemradio', {name: /저녁 예배/});
    fireEvent.keyDown(row, {key: 'Enter'});
    expect(screen.queryByRole('textbox')).toBeNull();
    await waitFor(() =>
      expect(api.service.open).toHaveBeenCalledWith({serviceId: second}),
    );
  });

  it('opens a service through the merged contract without sending output commands', async () => {
    const {api, user, live, send} = setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /저녁 예배/}));
    await waitFor(() => expect(useShow.getState().serviceId).toBe(second));
    expect(api.service.open).toHaveBeenCalledWith({serviceId: second});
    expect(runningWork.getSnapshot()).toEqual([]);
    expect(useLive.getState().state).toBe(live);
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('leaves the current service and output intact when an id is no longer installed', async () => {
    const {api, user, live, onProblem, send} = setup();
    vi.spyOn(api.service, 'open').mockResolvedValueOnce({
      ok: false,
      error: {reason: 'missing'},
    });
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /저녁 예배/}));
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({key: 'service-picker:missing'}),
      ),
    );
    expect(runningWork.getSnapshot()).toMatchObject([
      {place: 'servicePicker', failed: true},
    ]);
    expect(useShow.getState().serviceId).toBe(first);
    expect(useLive.getState().state).toBe(live);
    expect(send).not.toHaveBeenCalled();
  });

  it('ignores the current choice and permits opening read-only services', async () => {
    const {api, user} = setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /주일 예배/}));
    expect(api.service.open).not.toHaveBeenCalled();
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /수요 예배/}));
    await waitFor(() => expect(useShow.getState().serviceId).toBe(third));
    expect(useShow.getState().readOnly).toBe(true);
  });

  it('allows choosing an installed service when none is open', async () => {
    const {user} = setup();
    act(() => applyService(null));
    await user.click(screen.getByRole('button', {name: '예배 순서'}));
    await screen.findAllByRole('menuitemradio');
    await user.click(screen.getByRole('menuitemradio', {name: /저녁 예배/}));
    await waitFor(() => expect(useShow.getState().serviceId).toBe(second));
  });

  it('keeps a pushed list over a slower initial read and releases it on unmount', async () => {
    const {api, user, push, stopList, view} = setup();
    let finish: (entries: readonly ServiceEntry[]) => void = () => undefined;
    vi.spyOn(api.services, 'list').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    await user.click(screen.getByRole('button', {name: '주일 예배'}));
    act(() => push(entries.filter(entry => entry.id !== third)));
    await screen.findAllByRole('menuitemradio');
    await act(async () => {
      finish(entries);
      await Promise.resolve();
    });
    expect(screen.queryByRole('menuitemradio', {name: /수요 예배/})).toBeNull();
    view.unmount();
    expect(stopList).toHaveBeenCalledOnce();
  });

  it('does not let an older open response overwrite another service push or accept duplicate clicks', async () => {
    const {api, user} = setup();
    let finish: (value: ServiceOpenResult) => void = () => undefined;
    vi.spyOn(api.service, 'open').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /저녁 예배/}));
    await user.click(screen.getByRole('button', {name: '주일 예배'}));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(api.service.open).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(runningWork.getSnapshot()).toMatchObject([
        {place: 'servicePicker', failed: false},
      ]),
    );
    act(() => applyService(projection(third)));
    await act(async () => {
      finish({ok: true, value: projection(second)});
      await Promise.resolve();
    });
    expect(useShow.getState().serviceId).toBe(third);
    expect(runningWork.getSnapshot()).toEqual([]);
  });

  it('reports rejected opens with their cause and keeps the current service', async () => {
    const {api, user, onProblem} = setup();
    vi.spyOn(api.service, 'open').mockRejectedValueOnce(
      new Error('Open failed'),
    );
    const log = vi.spyOn(api.log, 'write');
    await openMenu(user);
    await user.click(screen.getByRole('menuitemradio', {name: /저녁 예배/}));
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(log.mock.calls[0]?.[0].detail).toContain('Open failed');
    expect(useShow.getState().serviceId).toBe(first);
  });

  it('reports a list-read failure to the same host', async () => {
    const {api, user, onProblem} = setup();
    vi.spyOn(api.services, 'list').mockRejectedValueOnce(
      new Error('Read failed'),
    );
    await user.click(screen.getByRole('button', {name: '주일 예배'}));
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({key: 'service-picker:load'}),
      ),
    );
  });
});
