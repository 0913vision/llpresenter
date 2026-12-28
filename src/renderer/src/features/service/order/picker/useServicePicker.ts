import {runningWork} from '@renderer/platform/runningWork';
import {followLatest} from '@core/common/followLatest';
import {logFailure} from '@renderer/platform/logFailure';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {openServiceOrder} from '@renderer/session/show/show';
import {useServiceSwitchGuard} from '../../useServiceSwitchGuard';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import {useShow} from '@renderer/session/show/showStore';

const problemTitles = {
  load: '예배 목록을 불러오지 못했습니다.',
  open: '예배를 열지 못했습니다.',
  missing: '예배를 열지 못했습니다. 목록에서 다른 예배를 선택하십시오.',
  busy: '다른 예배를 여는 중입니다. 잠시 후 다시 시도하십시오.',
};

function problemNotice(cause: keyof typeof problemTitles): Notice {
  return {
    key: `service-picker:${cause}`,
    kind: 'warning',
    icon: 'warning',
    title: problemTitles[cause],
    time: noticeTime(),
  };
}

function sorted(entries: readonly ServiceEntry[]): readonly ServiceEntry[] {
  return [...entries].sort(
    (left, right) =>
      left.name.localeCompare(right.name, 'ko') ||
      left.id.localeCompare(right.id),
  );
}

/** Loads the service menu on demand and opens services through main. */
export function useServicePicker(onProblem: (notice: Notice) => void) {
  const guard = useServiceSwitchGuard();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<ServiceEntry['id'] | null>(null);
  const [point, setPoint] = useState<{id: ServiceEntry['id']} | undefined>();
  const [entries, setEntries] = useState<readonly ServiceEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(false);
  const pending = useRef(false);
  const serviceChanges = useRef(0);
  useEffect(() => {
    alive.current = true;
    const stop = useShow.subscribe((next, previous) => {
      if (next.serviceId !== previous.serviceId) serviceChanges.current++;
    });
    return () => {
      alive.current = false;
      stop();
    };
  }, []);

  const report = (cause: keyof typeof problemTitles): void =>
    onProblem(problemNotice(cause));
  useEffect(() => {
    const api = window.llp;
    if (!open || api === undefined) return undefined;
    return followLatest(
      {
        read: () => api.services.list(),
        subscribe: listener => api.services.subscribeList(listener),
      },
      {
        apply: next => {
          setEntries(sorted(next));
          setReady(true);
        },
        failed: (cause, pushed) => {
          logFailure(api, 'Could not load the service list', cause);
          if (pushed) return;
          setReady(true);
          onProblem(problemNotice('load'));
        },
      },
    );
  }, [open, onProblem]);

  const close = (): void => {
    setTarget(null);
    setPoint(undefined);
    setOpen(false);
    setReady(false);
    setEntries([]);
    setQuery('');
  };
  const toggle = (): void => {
    if (pending.current || window.llp === undefined) return;
    if (open) {
      close();
      return;
    }
    setEntries([]);
    setQuery('');
    setOpen(true);
  };
  const choose = async (
    entry: Pick<ServiceEntry, 'id' | 'name'>,
    create?: () => Promise<ServiceEntry['id'] | null>,
    onOpened?: () => void,
  ): Promise<void> => {
    const api = window.llp;
    if (pending.current || api === undefined) return;
    close();
    if (!create && entry.id === useShow.getState().serviceId) return;
    pending.current = true;
    setBusy(true);
    const changes = serviceChanges.current;
    const job = runningWork.start('serviceOpen');
    try {
      const id = create ? await create() : entry.id;
      if (id === null) {
        job.fail();
        if (alive.current) report('open');
        return;
      }
      const answer = await api.service.open({serviceId: id});
      if (!answer.ok) {
        job.fail();
        if (alive.current) {
          report(
            answer.error.reason === 'failed' ? 'open' : answer.error.reason,
          );
        }
        return;
      }
      const next = answer.value;
      if (next.id !== id) {
        job.fail();
        if (alive.current) report('open');
        return;
      }
      job.done();
      if (!alive.current) return;
      onOpened?.();
      if (
        changes === serviceChanges.current ||
        useShow.getState().serviceId === next.id
      ) {
        openServiceOrder(next);
      }
    } catch (cause) {
      job.fail();
      logFailure(api, 'Could not open the service', cause);
      if (alive.current) report('open');
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const select = (
    entry: Pick<ServiceEntry, 'id' | 'name'>,
    create?: () => Promise<ServiceEntry['id'] | null>,
    onOpened?: () => void,
  ): void => {
    if (!create && entry.id === useShow.getState().serviceId) {
      close();
      return;
    }
    close();
    guard.request({kind: 'open', name: entry.name}, () => {
      choose(entry, create, onOpened).catch((cause: unknown) => {
        console.error('Failed to report a service selection:', cause);
      });
    });
  };
  const visible = useMemo(() => {
    const text = query.normalize('NFC').trim().toLocaleLowerCase('ko');
    return entries.filter(entry =>
      entry.name.normalize('NFC').toLocaleLowerCase('ko').includes(text),
    );
  }, [entries, query]);
  // NOTE(0913vision): The list push can arrive before or after the edit reply.
  if (target !== null && entries.some(entry => entry.id === target)) {
    if (!visible.some(entry => entry.id === target)) setQuery('');
    setPoint({id: target});
    setTarget(null);
  }
  return {
    mark: (id: ServiceEntry['id']) => setTarget(id),
    point,
    open,
    ready,
    query,
    setQuery: (value: string) => {
      setTarget(null);
      setPoint(undefined);
      setQuery(value);
    },
    entries,
    visible,
    busy,
    toggle,
    close,
    select,
    guardDialog: guard.dialog,
  };
}
