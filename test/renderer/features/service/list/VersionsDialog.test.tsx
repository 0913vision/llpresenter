import type {LlpApi} from '@contracts/ipc/api';
import {VersionsDialog} from '@renderer/features/service/list/VersionsDialog';
import {emptyLiveState} from '@core/schema/live/live';
import {act, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {ids, pastDocument} from '@fixtures/core/serviceList';
import {sampleService} from '@fixtures/renderer/session/sampleService';
import {applyService} from '@renderer/session/show/show';
import {useServiceActions} from '@renderer/features/service/list/useServiceActions';
import {useLive} from '@renderer/session/live';
import type {VersionSummary} from '@core/schema/services/serviceVersions';

afterEach(() => {
  delete window.llp;
  applyService(null);
  vi.unstubAllGlobals();
});

function setup(
  versions: VersionSummary[],
  ready: Promise<boolean> = Promise.resolve(true),
) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  useLive.setState({state: null});
  const copy = vi.fn();
  window.llp = mockLlpApi({
    service: {
      versions: async request => {
        if (request.kind === 'list') {
          await ready;
          return {kind: 'list', versions};
        }
        if (request.kind === 'read') {
          return {
            kind: 'read',
            copyName: '주일 예배 (12월 28일 00:52)',
            service:
              request.key === versions[0]?.key
                ? pastDocument.service
                : {...pastDocument.service, order: []},
          };
        }
        copy(request.key);
        return {kind: 'copy', id: ids.created};
      },
      open: async () => ({
        ok: true,
        value: {...sampleService, id: ids.created},
      }),
    },
  });
  function Menu() {
    const {entries, dialogs} = useServiceActions({
      onOpen: () => undefined,
      onProblem: vi.fn(),
    });
    const row = entries.versions;
    return (
      <>
        <button
          disabled={row.disabled}
          title={row.title}
          onClick={() => row.onSelect?.()}
        >
          {row.label}
        </button>
        {dialogs}
      </>
    );
  }
  render(<Menu />);
  return {
    user: userEvent.setup(),
    copy,
    trigger: screen.getByRole('button', {name: '백업에서 열기…'}),
  };
}

it('gives the reason when no service is open', () => {
  applyService(null);
  const {trigger} = setup([]);
  expect(trigger.getAttribute('title')).toBe('열린 예배가 없습니다.');
  expect(trigger.matches(':disabled')).toBe(true);
});

it('shows only close when there are no versions and restores focus on Escape', async () => {
  applyService({...sampleService, id: ids.past});
  const {user, trigger} = setup([]);
  await user.click(trigger);
  await screen.findByText('백업 없음');
  expect(screen.queryByText('사본으로 열기')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('dialog'));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

it('selects the newest, previews a different version and opens it on Enter', async () => {
  applyService({...sampleService, id: ids.past});
  const pending = Promise.withResolvers<boolean>();
  const {user, trigger, copy} = setup(
    [
      {key: 'new', time: 2000, backup: false, count: 1},
      {key: 'old', time: 1000, backup: true, count: 0},
    ],
    pending.promise,
  );
  await user.click(trigger);
  expect(document.activeElement).toBe(screen.getByRole('dialog'));
  expect(screen.queryByRole('option')).toBeNull();
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  await screen.findByText('찬양');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole('option', {selected: true}),
  );
  expect(screen.getByRole('dialog', {name: '백업'})).toBeDefined();
  expect(screen.getByRole('button', {name: '사본으로 열기'})).toBeDefined();
  expect(screen.getByText('항목 0개')).toBeDefined();
  expect(screen.getAllByText('항목 1개')).toHaveLength(2);
  await user.keyboard('{ArrowDown}');
  await waitFor(() => expect(screen.queryByText('찬양')).toBeNull());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(copy).toHaveBeenCalledWith('old'));
});

it('names the proposed copy in the output confirmation before creating it', async () => {
  applyService({...sampleService, id: ids.past});
  const {user, trigger, copy} = setup([
    {key: 'new', time: 2000, backup: false, count: 1},
  ]);
  useLive.setState({
    state: {...emptyLiveState(), outputs: {screen: true}, blackScreen: true},
  });
  await user.click(trigger);
  await screen.findByText('찬양');
  await user.keyboard('{Enter}');
  await screen.findByText(/주일 예배 \(12월 28일 00:52\)/);
  expect(copy).not.toHaveBeenCalled();
});

it('lists and reads the named service while a different service is open', async () => {
  applyService(sampleService);
  const versions = vi.fn<LlpApi['service']['versions']>();
  window.llp = mockLlpApi({service: {versions}});
  versions
    .mockResolvedValueOnce({
      kind: 'list',
      versions: [{key: 'copy', time: 0, count: 1, backup: false}],
    })
    .mockResolvedValueOnce({
      kind: 'read',
      service: pastDocument.service,
      copyName: '주일 예배',
    });
  render(
    <VersionsDialog
      target={{id: ids.past, name: '주일 예배'}}
      onClose={vi.fn()}
      onProblem={vi.fn()}
    />,
  );
  await waitFor(() =>
    expect(versions).toHaveBeenCalledWith({
      kind: 'read',
      serviceId: ids.past,
      key: 'copy',
    }),
  );
  expect(versions).toHaveBeenCalledWith({kind: 'list', serviceId: ids.past});
});
