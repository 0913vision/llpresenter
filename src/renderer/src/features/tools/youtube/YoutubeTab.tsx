import {useEffect, useState, type JSX} from 'react';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import type {Service} from '@core/schema/services/service';
import {broadcastBlocksService, broadcastDeleteReason} from '@core/youtube';
import {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {useOpenService} from '@renderer/session/service/openService';
import {BroadcastButton} from './BroadcastButton';
import {useBroadcastActions} from './useBroadcastActions';
import {
  Properties,
  PropertyControl,
  PropertyGroup,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {NewBroadcast} from './NewBroadcast';
import {ExistingBroadcast} from './ExistingBroadcast';
import {BroadcastMenu} from './BroadcastMenu';
import {BroadcastPicker} from './BroadcastPicker';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import styles from './YoutubeTab.module.css';

type Connection = ReturnType<typeof useYoutube>;

const quotaResetTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function DetailsButton(): JSX.Element {
  return (
    <BroadcastButton
      label="자세히 보기"
      onClick={() => window.llp?.window.openPreferences('youtube')}
    />
  );
}

function unavailable(
  state: YoutubeState | undefined,
  service: Service | null | undefined,
): string | undefined {
  if (!state) return '유튜브 상태를 불러오는 중입니다.';
  if (!state.signedIn) return 'Google에 로그인하십시오.';
  if (!state.streamId) return '스트림을 선택하십시오.';
  if (!service) return '예배를 먼저 여십시오.';
  if (broadcastBlocksService(state, service.id)) {
    const name = state.serviceName;
    const title =
      state.title === ''
        ? state.broadcastId
        : (state.title ?? state.broadcastId);
    const broadcast = title ? `‘${title}’ 방송` : '방송';
    return name
      ? `다른 예배의 방송이 진행 중입니다. ‘${name}’의 ${broadcast}을 확인하십시오.`
      : `다른 예배의 방송이 진행 중입니다. 해당 예배의 ${broadcast}을 확인하십시오.`;
  }
  return undefined;
}

/** Broadcast controls for the open service. */
export function YoutubeTab(): JSX.Element {
  const connection = useYoutube();
  const {state, reason} = connection;
  const service = useOpenService(view => view.service);
  const readOnly = useOpenService(view => view.readOnly);
  const message =
    localStorage.getItem('llpSelectCapture') === 'true'
      ? undefined
      : unavailable(state, service);
  const resetAt = state?.quotaResetAt;
  useEffect(() => {
    const youtube = window.llp?.youtube;
    youtube?.refreshBroadcast();
    return () => youtube?.hideBroadcast();
  }, []);
  return (
    <Properties className={styles.tab}>
      {!state && !reason ? (
        <PropertyControl>
          <DelayedBusyMark label="유튜브 상태를 불러오는 중입니다." />
        </PropertyControl>
      ) : message || !state || !service ? (
        <PropertyValue
          label="상태"
          value={message ?? ''}
          wrap
          action={<DetailsButton />}
        />
      ) : (
        <BroadcastRows
          key={service.id}
          service={service}
          state={state}
          connection={connection}
          readOnly={readOnly}
        />
      )}
      {reason ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            {reason}
          </span>
        </PropertyControl>
      ) : null}
      {resetAt !== undefined ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            {`YouTube 일일 요청 한도에 도달하여 ${quotaResetTime.format(resetAt)}까지 방송 상태 자동 확인을 멈춥니다.`}
          </span>
        </PropertyControl>
      ) : null}
    </Properties>
  );
}

interface RowsProps {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: Connection;
  readonly readOnly: boolean;
}

function BroadcastRows(props: RowsProps): JSX.Element {
  const {service, state} = props;
  const actions = useBroadcastActions();
  const [nextBroadcast, setNextBroadcast] = useState<string>();
  const current =
    state.serviceId === service.id ? state.broadcastId : undefined;
  const broadcastId = current !== nextBroadcast ? current : undefined;
  const busy = props.connection.busy || actions.pending !== undefined;

  function selectBroadcast(id: string | undefined): void {
    if (id === undefined) {
      setNextBroadcast(current);
    } else if (id === current) {
      setNextBroadcast(undefined);
    } else {
      actions.perform(
        'attach',
        async () => {
          const attached = await props.connection.request({
            kind: 'attachBroadcast',
            serviceId: service.id,
            broadcastId: id,
          });
          if (attached) setNextBroadcast(undefined);
          return attached;
        },
        {},
      );
    }
  }

  return (
    <PropertyGroup
      title="방송 정보"
      action={
        <span className={styles.actions}>
          <DetailsButton />
          {broadcastId ? (
            <BroadcastMenu
              key={broadcastId}
              title={state.title ?? broadcastId}
              deleteReason={
                busy
                  ? '다른 YouTube 요청이 진행 중입니다.'
                  : broadcastDeleteReason(state.lifecycle)
              }
              onDelete={() =>
                actions.perform(
                  'delete',
                  () =>
                    props.connection.request({
                      kind: 'deleteBroadcast',
                      broadcastId,
                    }),
                  {success: '방송을 삭제했습니다.'},
                )
              }
            />
          ) : null}
        </span>
      }
    >
      <BroadcastPicker
        broadcastId={broadcastId}
        title={state.title}
        disabled={busy}
        onSelect={selectBroadcast}
      />
      {broadcastId ? (
        <ExistingBroadcast
          key={broadcastId}
          service={service}
          state={state}
          connection={props.connection}
          broadcastId={broadcastId}
          actions={actions}
        />
      ) : (
        <NewBroadcast {...props} actions={actions} />
      )}
      <PropertyControl>
        <span className={styles.result}>
          {actions.result?.failed ? (
            <span role="alert" className={styles.error}>
              {actions.result.text}
            </span>
          ) : (
            <span role="status">{actions.result?.text}</span>
          )}
        </span>
      </PropertyControl>
    </PropertyGroup>
  );
}
