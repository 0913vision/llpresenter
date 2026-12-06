import {useState, type JSX} from 'react';
import type {Service} from '@core/schema/services/service';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {
  broadcastLabels,
  streamHealthLabels,
} from '@core/schema/youtube/youtube';
import {fillShareTemplate} from '@core/youtube';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {BroadcastButton} from './BroadcastButton';
import type {BroadcastActions} from './useBroadcastActions';
import {PropertyRow, PropertyValue} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {BroadcastMetadataForm} from './BroadcastMetadataForm';
import {worshipSnapshot} from '@renderer/features/preferences/pages/worshipSnapshot';
import styles from './YoutubeTab.module.css';

export function ExistingBroadcast({
  service,
  state,
  connection,
  broadcastId,
  actions,
  onNew,
}: {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly broadcastId: string;
  readonly actions: BroadcastActions;
  readonly onNew: () => void;
}): JSX.Element {
  const {request} = connection;
  const {pending, perform, copied} = actions;
  const busy = connection.busy || pending !== undefined;
  const [confirm, setConfirm] = useState(false);
  const lifecycle = state.lifecycle ?? 'created';
  const ended = lifecycle === 'complete';
  const link = state.link;
  const transition = (action: 'start' | 'stop'): void => {
    perform(
      action,
      () => request({kind: 'transitionBroadcast', broadcastId, action}),
      {
        success:
          action === 'start'
            ? '방송 시작을 요청했습니다.'
            : '방송을 종료했습니다.',
      },
    );
  };

  function copy(action: 'copyLink' | 'copyKakao', text: string): void {
    perform(
      action,
      async () => {
        await navigator.clipboard.writeText(text);
        return true;
      },
      {failure: '클립보드에 복사하지 못했습니다.'},
    );
  }

  return (
    <>
      <BroadcastMetadataForm
        broadcastId={broadcastId}
        state={state}
        disabled={busy}
        request={connection.requestWithFeedback}
      />
      <PropertyValue
        label="방송 링크"
        value={link ?? ''}
        action={
          <span className={styles.actions}>
            <BroadcastButton
              label="링크 복사"
              pending={pending === 'copyLink'}
              copyState={copied === 'copyLink' ? 'copied' : 'idle'}
              disabled={busy || !link}
              onClick={() => {
                if (link) copy('copyLink', link);
              }}
            />
            <BroadcastButton
              label="카톡 공지 복사"
              pending={pending === 'copyKakao'}
              copyState={copied === 'copyKakao' ? 'copied' : 'idle'}
              disabled={busy || !link}
              onClick={() => {
                if (!link) return;
                const snapshot = worshipSnapshot(service, new Date());
                copy(
                  'copyKakao',
                  fillShareTemplate(service.youtube?.kakaoMessage ?? '', {
                    ...snapshot,
                    broadcastLink: link,
                  }),
                );
              }}
            />
          </span>
        }
      />
      <PropertyValue
        label="상태"
        value={
          state.lifecycle
            ? broadcastLabels[lifecycle]
            : '방송 상태를 불러오는 중입니다.'
        }
      />
      <PropertyValue
        label="스트림 상태"
        value={streamHealthLabels[state.health]}
      />
      <PropertyRow label="방송">
        {({controlId}) =>
          ended && pending !== 'stop' ? (
            <BroadcastButton
              id={controlId}
              label="새 방송"
              disabled={busy}
              onClick={onNew}
            />
          ) : (
            <div id={controlId} className={styles.actions}>
              <BroadcastButton
                label="방송 시작"
                variant="primary"
                pending={pending === 'start'}
                disabled={
                  busy ||
                  !state.lifecycle ||
                  lifecycle === 'live' ||
                  lifecycle === 'liveStarting' ||
                  lifecycle === 'testStarting'
                }
                onClick={() => transition('start')}
              />
              <BroadcastButton
                label="방송 중단"
                pending={pending === 'stop'}
                disabled={
                  busy || (lifecycle !== 'live' && lifecycle !== 'testing')
                }
                onClick={() => setConfirm(true)}
              />
            </div>
          )
        }
      </PropertyRow>
      {confirm && !ended ? (
        <AlertDialog
          icon="warning"
          title="방송을 중단하시겠습니까?"
          actions={[
            {label: '취소', escape: true, onSelect: () => setConfirm(false)},
            {
              label: '방송 중단',
              primary: true,
              onSelect: () => {
                setConfirm(false);
                transition('stop');
              },
            },
          ]}
        />
      ) : null}
    </>
  );
}
