import {useState, type JSX} from 'react';
import type {UpdateApi} from '@contracts/ipc/update';
import type {UpdateAction, UpdateStatus} from '@core/schema/app/update';
import {AlertDialog, type AlertAction} from '@renderer/ui/popups/AlertDialog';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import {useOutputs} from '@renderer/session/live';
import {isInProgress, UpdateProgressDialog} from './UpdateProgressDialog';
import {objectParticle} from '@core/common/korean';
import {updateChoices, updateFacts, updateTitle} from './updateText';
import {useUpdateSnapshot} from './useUpdateSnapshot';

/** The notice key of the update notice. */
export const UPDATE_NOTICE_KEY = 'app:update';

/** The icon of the update dialog: what the status is about. */
function updateIcon(status: UpdateStatus): string {
  switch (status.kind) {
    case 'available':
    case 'downloaded':
      return 'download';
    case 'latest':
      return 'checkc';
    case 'error':
      return 'warning';
    case 'idle':
    case 'unsupported':
    case 'checking':
    case 'downloading':
    case 'installing':
    case 'restarting':
      return 'info';
  }
}

/**
 * What the update shows: a dialog that asks or reports, a notice while it
 * checks or while an offer waits for the operator, or nothing. One
 * result serves the app's notice stack and its dialog.
 */
export function useUpdate(
  api: UpdateApi | undefined,
  resumeEdits?: () => void,
): {
  readonly dialog: JSX.Element | null;
  readonly notice: Notice | null;
  readonly dismiss: () => void;
} {
  const snapshot = useUpdateSnapshot(api, resumeEdits);
  const [reviewing, setReviewing] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const outputs = useOutputs();
  const live = Object.values(outputs).some(Boolean);
  const act = (action: UpdateAction['action']): void => {
    if (snapshot === null) return;
    if (
      snapshot.notice &&
      snapshot.status.kind === 'available' &&
      (action === 'dismiss' || action === 'later')
    ) {
      setDismissed(snapshot.status.version);
      setReviewing(undefined);
    }
    api?.act({action, revision: snapshot.revision});
  };
  const dismiss = (): void => act('dismiss');
  if (
    snapshot === null ||
    !snapshot.visible ||
    snapshot.status.kind === 'idle'
  ) {
    return {dialog: null, notice: null, dismiss};
  }
  const {status} = snapshot;
  if (isInProgress(status)) {
    return {
      notice: null,
      dismiss,
      dialog: <UpdateProgressDialog status={status} />,
    };
  }
  const outputsOn = live || snapshot.outputsOn;
  const automatic = snapshot.notice === true && status.kind === 'available';
  if (automatic && status.version === dismissed) {
    return {dialog: null, notice: null, dismiss};
  }
  const asNotice = automatic && status.version !== reviewing;
  const title = snapshot.busy
    ? '업데이트를 확인 중이거나 내려받는 중입니다.'
    : status.kind === 'downloaded' && outputsOn
      ? `화면을 끄고 새 버전 ${status.version}${objectParticle(status.version)} 설치하시겠습니까?`
      : updateTitle(status);
  const facts = updateFacts(status, {outputsOn, asNotice});
  if (asNotice || status.kind === 'checking') {
    return {
      dialog: null,
      dismiss,
      notice: {
        key: UPDATE_NOTICE_KEY,
        kind: 'info',
        icon: 'info',
        title:
          status.kind === 'available'
            ? `새 버전(${status.version})이 있습니다.`
            : title,
        time: noticeTime(),
        meta: facts,
        actions:
          status.kind === 'available'
            ? [
                {
                  icon: 'download',
                  label: '업데이트 확인',
                  onSelect: () => setReviewing(status.version),
                },
              ]
            : undefined,
      },
    };
  }
  const choices = updateChoices(status);
  // NOTE(0913vision): A result to read closes with its one button or Esc; a
  // failure also offers 닫기 beside 다시 시도, since a confirmation has no close
  // button.
  const closes = choices.action === 'dismiss';
  const actions: AlertAction[] = [
    ...(choices.later || closes
      ? []
      : [{label: '닫기', onSelect: dismiss, escape: true}]),
    {
      label: choices.label,
      primary: true,
      escape: closes,
      onSelect: () => act(choices.action),
    },
  ];
  return {
    notice: null,
    dismiss,
    dialog: (
      <AlertDialog
        key={status.kind}
        icon={updateIcon(status)}
        title={title}
        meta={facts}
        {...(choices.later
          ? {onCancel: () => act('later'), cancelLabel: '나중에'}
          : {})}
        actions={actions}
      />
    ),
  };
}
