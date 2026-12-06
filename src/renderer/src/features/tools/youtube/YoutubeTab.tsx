import {useState, type JSX} from 'react';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import type {Service} from '@core/schema/services/service';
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
import {BroadcastDraftMenu} from './BroadcastDraftMenu';
import styles from './YoutubeTab.module.css';

type Connection = ReturnType<typeof useYoutube>;

const draftSwitch: unknown = import.meta.env.VITE_YT_EDIT_DRAFT;
const DRAFT_MODE =
  import.meta.env.MODE === 'development' &&
  (draftSwitch === 'a' || draftSwitch === 'b')
    ? draftSwitch
    : undefined;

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
  if (
    state.broadcastId &&
    state.lifecycle !== 'complete' &&
    state.serviceId !== service.id
  ) {
    return '다른 예배의 방송이 진행 중입니다. 해당 예배를 여십시오.';
  }
  return undefined;
}

/** Broadcast controls for the open service. */
export function YoutubeTab(): JSX.Element {
  const connection = useYoutube();
  const {state, reason} = connection;
  const service = useOpenService(view => view.service);
  const readOnly = useOpenService(view => view.readOnly);
  const message = unavailable(state, service);
  return (
    <Properties className={styles.tab}>
      {message || !state || !service ? (
        <PropertyValue
          label="상태"
          value={message ?? ''}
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
  const [draftTitle, setDraftTitle] = useState<{id: string; title: string}>();
  const current =
    state.serviceId === service.id ? state.broadcastId : undefined;
  const existing =
    current && current !== nextBroadcast && actions.pending !== 'create';
  const canDelete = ['created', 'ready', 'complete'].some(
    status => status === state.lifecycle,
  );
  return (
    <PropertyGroup
      title="방송 정보"
      action={
        DRAFT_MODE && existing ? (
          <span className={styles.actions}>
            <DetailsButton />
            <BroadcastDraftMenu
              title={
                (draftTitle?.id === current ? draftTitle.title : state.title) ??
                ''
              }
              deleteReason={
                canDelete ? undefined : '방송을 종료한 후 삭제하십시오.'
              }
              onDelete={() => setNextBroadcast(current)}
            />
          </span>
        ) : (
          <DetailsButton />
        )
      }
    >
      {existing ? (
        <ExistingBroadcast
          key={current}
          service={service}
          state={state}
          connection={props.connection}
          broadcastId={current}
          actions={actions}
          onNew={() => setNextBroadcast(current)}
          draftMode={DRAFT_MODE}
          onDraftTitleSaved={title => setDraftTitle({id: current, title})}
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
