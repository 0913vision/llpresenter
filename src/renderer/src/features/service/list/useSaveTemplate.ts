import {settle} from '@renderer/platform/settle';
import {useState} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {copyName} from '@core/common/copyName';
import type {ServiceId, TemplateId} from '@core/schema/common/ids';
import {
  type Notice,
  noticeTime,
  warningNotice,
} from '@renderer/ui/popups/notices';
import {appliedId, asServiceId, editApplied} from './serviceEdits';
import {useAlive} from '@renderer/ui/useAlive';
import {useShow} from '@renderer/session/show/showStore';
import {NAME_LIMIT} from '@core/schema/common/primitives';

type SaveTemplateApi = Pick<LlpApi, 'content' | 'templates' | 'log'>;
interface TemplateService {
  readonly id: ServiceId;
  readonly name: string;
}

/** A 템플릿 with the open service's name already exists; the operator decides. */
export interface TemplateConflict {
  readonly name: string;
}

interface PendingConflict extends TemplateConflict {
  readonly serviceId: ServiceId;
  readonly existing: TemplateId;
  readonly taken: ReadonlySet<string>;
}

const problemTitles = {
  'not-saved': '템플릿을 저장하지 못했습니다.',
  'not-replaced': '기존 템플릿을 삭제하지 못했습니다.',
} as const;

type SaveProblem = keyof typeof problemTitles;

// NOTE(0913vision): Overwriting saves the new 템플릿 first and deletes the old one
// only once the new one is on disk, so a failure or a crash never loses the
// 템플릿 the operator had. A new 템플릿 that main holds only in memory (write-failed)
// keeps the old one; main's 저장할 수 없음 card tells the operator.
async function writeTemplate({
  api,
  serviceId,
  name,
  replace,
}: {
  readonly api: SaveTemplateApi;
  readonly serviceId: ServiceId;
  readonly name: string;
  readonly replace?: TemplateId | undefined;
}): Promise<SaveProblem | null> {
  const saved = await settle(api, 'Could not save a 템플릿', () =>
    api.content.edit({type: 'service.saveAsTemplate', serviceId, name}),
  );
  if (saved === undefined || !saved.ok || appliedId(saved) === null) {
    return 'not-saved';
  }
  if (replace === undefined) return null;
  const removed = await settle(api, 'Could not delete a 템플릿', () =>
    api.content.edit({type: 'template.delete', templateId: replace}),
  );
  return removed !== undefined && editApplied(removed) ? null : 'not-replaced';
}

/**
 * Names a service copy before saving, and asks before replacing a taken name.
 */
export function useSaveTemplate({
  onProblem,
}: {
  readonly onProblem: (notice: Notice) => void;
}) {
  const api = window.llp;
  const currentId = useShow(view => view.serviceId);
  const currentName = useShow(view => view.serviceName);
  const [naming, setNaming] = useState<TemplateService | null>(null);
  const [conflict, setConflict] = useState<PendingConflict | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useAlive();

  const serviceId = asServiceId(currentId);
  const report = (problem: SaveProblem | null): void => {
    if (problem === null) return;
    onProblem(
      warningNotice(`save-template:${problem}`, problemTitles[problem]),
    );
  };
  const finish = (write: Promise<SaveProblem | null>, name: string): void => {
    write
      .then(problem => {
        if (!alive.current) return;
        setBusy(false);
        setConflict(null);
        if (problem !== null) {
          report(problem);
          return;
        }
        setNaming(null);
        onProblem({
          key: 'save-template:success',
          kind: 'info',
          icon: 'frame',
          title: `템플릿으로 저장했습니다. (${name})`,
          time: noticeTime(),
        });
      })
      .catch((cause: unknown) => {
        console.error('Failed to finish saving a 템플릿:', cause);
      });
  };

  const save = (target?: TemplateService): void => {
    const id = target?.id ?? serviceId;
    if (
      api === undefined ||
      id === null ||
      busy ||
      naming !== null ||
      conflict !== null
    ) {
      return;
    }
    setNaming({id, name: target?.name ?? currentName});
  };
  const saveNamed = (value: string): void => {
    const name = value.trim();
    if (api === undefined || naming === null || busy || name === '') return;
    const id = naming.id;
    setBusy(true);
    settle(api, 'Could not read the 템플릿 list', () => api.templates.list())
      .then(entries => {
        if (!alive.current) return;
        if (entries === undefined) {
          setBusy(false);
          report('not-saved');
          return;
        }
        const existing = entries.find(entry => entry.name === name);
        if (existing === undefined) {
          finish(writeTemplate({api, serviceId: id, name}), name);
          return;
        }
        setBusy(false);
        setNaming(null);
        setConflict({
          name,
          serviceId: id,
          existing: existing.id,
          taken: new Set(entries.map(entry => entry.name)),
        });
      })
      .catch((cause: unknown) => {
        console.error('Failed to start saving a 템플릿:', cause);
      });
  };

  const saveNew = (): void => {
    if (api === undefined || conflict === null || busy) return;
    const name = copyName(conflict.name, conflict.taken, {
      maxLength: NAME_LIMIT,
    });
    setBusy(true);
    finish(writeTemplate({api, serviceId: conflict.serviceId, name}), name);
  };
  const overwrite = (): void => {
    if (api === undefined || conflict === null || busy) return;
    setBusy(true);
    finish(
      writeTemplate({
        api,
        serviceId: conflict.serviceId,
        name: conflict.name,
        replace: conflict.existing,
      }),
      conflict.name,
    );
  };
  const cancel = (): void => {
    if (!busy) {
      setNaming(null);
      setConflict(null);
    }
  };

  return {
    canSave:
      api !== undefined &&
      serviceId !== null &&
      !busy &&
      naming === null &&
      conflict === null,
    save: () => save(),
    saveService: (target: TemplateService) => save(target),
    naming,
    saveNamed,
    conflict: conflict === null ? null : {name: conflict.name},
    busy,
    saveNew,
    overwrite,
    cancel,
  };
}
