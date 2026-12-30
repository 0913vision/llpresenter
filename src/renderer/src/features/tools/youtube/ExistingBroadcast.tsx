import {useState, type JSX} from 'react';
import type {Service} from '@core/schema/services/service';
import type {
  StudioChatStep,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {
  broadcastLabels,
  streamHealthLabels,
  UNLIST_REPLAY_LABEL,
} from '@core/schema/youtube/youtube';
import {fillShareTemplate} from '@core/youtube';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {BroadcastButton} from './BroadcastButton';
import type {BroadcastActions} from './useBroadcastActions';
import {PropertyRow, PropertyValue} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {BroadcastMetadataForm} from './BroadcastMetadataForm';
import {broadcastTimeLabel} from './BroadcastPicker';
import {worshipSnapshot} from '@renderer/features/preferences/pages/worshipSnapshot';
import styles from './YoutubeTab.module.css';

const STUDIO_STEPS: Readonly<Record<StudioChatStep, string>> = {
  browser: '브라우저 시작',
  load: '방송 열기',
  edit: '방송 수정 열기',
  customize: '맞춤설정 열기',
  chat: '실시간 채팅 설정',
  details: '세부정보 열기',
  comments: '댓글 설정',
  replay: '다시보기 설정',
  save: '저장',
  reload: '새로 고침',
  verify: '저장 결과 확인',
};

const STUDIO_FAILURES = {
  chat: '채팅 설정을 확인할 수 없습니다.',
  comments: '댓글을 확인할 수 없습니다.',
  replay: '다시보기 설정을 확인할 수 없습니다.',
};

function studioSettingValue(
  setting: YoutubeState['studioComments'],
  kind: keyof typeof STUDIO_FAILURES,
): string | JSX.Element {
  switch (setting?.status) {
    case undefined:
      return kind === 'chat' ? '꺼짐 여부 미확인' : '미확인';
    case 'pending':
      return (
        <DelayedBusyMark
          label={
            setting.step
              ? STUDIO_STEPS[setting.step]
              : kind === 'replay'
                ? '확인 중'
                : '끄는 중'
          }
        />
      );
    case 'on':
      return '켜짐 확인';
    case 'off':
      return '꺼짐 확인';
    case 'paused':
      return '일시중지';
    case 'signed-out':
      return '스튜디오에 로그인하십시오.';
    case 'failed':
      return `${STUDIO_FAILURES[kind]} (${STUDIO_STEPS[setting.step]})`;
  }
}

export function ExistingBroadcast({
  service,
  state,
  connection,
  broadcastId,
  actions,
}: {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly broadcastId: string;
  readonly actions: BroadcastActions;
}): JSX.Element {
  const {request} = connection;
  const {pending, perform, copied} = actions;
  const busy = connection.busy || pending !== undefined;
  const [confirm, setConfirm] = useState(false);
  const {lifecycle, startArmed} = state;
  const ended = lifecycle === 'complete';
  const link = state.link;
  const transition = (action: 'start' | 'stop'): void => {
    perform(
      action,
      () =>
        startArmed && action === 'start'
          ? request({kind: 'cancelStart', broadcastId})
          : request({kind: 'transitionBroadcast', broadcastId, action}),
      {
        success:
          startArmed && action === 'start'
            ? '방송 시작을 취소했습니다.'
            : action === 'start'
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
      {failure: '클립보드에 복사할 수 없습니다.'},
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
      {state.scheduledStart ? (
        <PropertyValue
          label="예약 시간"
          value={broadcastTimeLabel(state.scheduledStart)}
        />
      ) : null}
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
      {!ended ? (
        <PropertyValue
          label="실시간 채팅"
          value={studioSettingValue(state.studioChat, 'chat')}
          wrap
          stacked
          action={
            <span className={styles.actions}>
              {state.studioChat?.status === 'signed-out' &&
              state.studioAccount !== 'signed-in' ? (
                <BroadcastButton
                  label="스튜디오 로그인…"
                  pending={pending === 'signInStudio'}
                  disabled={busy || state.studioAccount === 'signing-in'}
                  onClick={() =>
                    perform(
                      'signInStudio',
                      () => request({kind: 'signInStudio'}),
                      {},
                    )
                  }
                />
              ) : state.studioChat?.status !== 'off' ||
                state.studioComments?.status === 'failed' ||
                state.studioReplay?.status === 'failed' ? (
                <BroadcastButton
                  label={
                    state.studioChat?.status === 'off'
                      ? '다시 확인'
                      : '채팅 끄기'
                  }
                  pending={pending === 'disableStudioChat'}
                  disabled={
                    busy ||
                    state.studioChat?.status === 'pending' ||
                    state.studioAccount === 'signing-in'
                  }
                  onClick={() =>
                    perform(
                      'disableStudioChat',
                      () => request({kind: 'disableStudioChat', broadcastId}),
                      {},
                    )
                  }
                />
              ) : null}
              <BroadcastButton
                label="YouTube Studio 열기"
                title="수정 → 맞춤설정 → 실시간 채팅"
                pending={pending === 'openStudio'}
                disabled={busy || state.studioChat?.status === 'pending'}
                onClick={() =>
                  perform(
                    'openStudio',
                    () => request({kind: 'openStudio', broadcastId}),
                    {failure: 'YouTube Studio를 열 수 없습니다.'},
                  )
                }
              />
            </span>
          }
        />
      ) : null}
      {!ended ? (
        <PropertyValue
          label="댓글"
          value={studioSettingValue(state.studioComments, 'comments')}
          wrap
          stacked
        />
      ) : null}
      {!ended ? (
        <PropertyValue
          label={UNLIST_REPLAY_LABEL}
          value={studioSettingValue(state.studioReplay, 'replay')}
          wrap
          stacked
        />
      ) : null}
      <PropertyValue
        label="상태"
        value={
          lifecycle === undefined ? '알 수 없음' : broadcastLabels[lifecycle]
        }
      />
      <PropertyValue
        label="스트림 상태"
        value={
          state.signalActive && state.health === 'noData'
            ? '방송 신호 수신 중'
            : streamHealthLabels[
                state.signalActive === false ? 'noData' : state.health
              ]
        }
      />
      {!ended || pending === 'stop' ? (
        <PropertyRow label="동작">
          {({controlId}) => (
            <div id={controlId} className={styles.actions}>
              <BroadcastButton
                label={startArmed ? '시작 취소' : '방송 시작'}
                variant="primary"
                pending={pending === 'start'}
                disabled={
                  busy ||
                  (!startArmed && lifecycle === undefined) ||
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
          )}
        </PropertyRow>
      ) : null}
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
