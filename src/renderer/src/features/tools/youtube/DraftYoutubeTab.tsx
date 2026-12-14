import {useState, type JSX} from 'react';
import type {
  YoutubeCommand,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import {useOpenService} from '@renderer/session/service/openService';
import {
  Properties,
  PropertyGroup,
  PropertyControl,
} from '@renderer/ui/panels/PropertyRow';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Button} from '@renderer/ui/buttons/Button';
import {NewBroadcast} from './NewBroadcast';
import {ExistingBroadcast} from './ExistingBroadcast';
import {useBroadcastActions} from './useBroadcastActions';
import styles from './YoutubeTab.module.css';

declare const LLP_DRAFT_ATTACH: string;
export const attachDraft =
  typeof LLP_DRAFT_ATTACH === 'undefined' ? '' : LLP_DRAFT_ATTACH;

const broadcasts = [
  {
    id: 'draft-one',
    title: '방송 1',
    time: '12월 20일 오전 10:00',
    privacy: 'public',
    lifecycle: 'ready',
  },
  {
    id: 'draft-two',
    title: '방송 2',
    time: '12월 21일 오후 2:00',
    privacy: 'unlisted',
    lifecycle: 'ready',
  },
  {
    id: 'draft-three',
    title: '방송 3',
    time: '12월 22일 오후 7:00',
    privacy: 'private',
    lifecycle: 'ready',
  },
] as const;
type DraftBroadcast = (typeof broadcasts)[number];

function useFakeYoutube() {
  const [state, setState] = useState<YoutubeState>({
    signedIn: true,
    streams: [],
    streamId: 'draft-stream',
    health: 'noData',
    details: DEFAULT_BROADCAST_DETAILS,
  });
  function requestWithFeedback(command: YoutubeCommand) {
    let next = state;
    if (command.kind === 'update' || command.kind === 'updateBroadcast') {
      next = {
        ...state,
        title: command.title,
        description: command.description,
        privacy: command.privacy,
      };
    } else if (command.kind === 'updatePrivacy') {
      next = {...state, privacy: command.privacy};
    } else if (command.kind === 'create') {
      next = {
        ...state,
        serviceId: command.serviceId,
        broadcastId: 'draft-created',
        title: command.settings.title,
        description: command.settings.description,
        privacy: command.settings.privacy,
        lifecycle: 'created',
      };
    } else if (command.kind === 'disableStudioChat') {
      next = {...state, studioChat: {status: 'off'}};
    } else if (command.kind === 'saveBroadcastOptions' && command.details) {
      next = {
        ...state,
        ...(state.details
          ? {details: {...state.details, ...command.details}}
          : {}),
        ...(command.details.comments === undefined
          ? {}
          : {
              studioComments: {status: command.details.comments ? 'on' : 'off'},
            }),
        ...(command.details.unlistReplay === undefined
          ? {}
          : {
              studioReplay: {
                status: command.details.unlistReplay ? 'on' : 'off',
              },
            }),
      };
    } else if (command.kind === 'transitionBroadcast') {
      next = {
        ...state,
        lifecycle: command.action === 'start' ? 'live' : 'complete',
      };
    } else if (command.kind === 'deleteBroadcast') {
      next = {
        signedIn: true,
        streams: [],
        streamId: 'draft-stream',
        health: 'noData',
      };
    }
    setState(next);
    return Promise.resolve({ok: true, state: next});
  }
  async function request(command: YoutubeCommand): Promise<boolean> {
    return (await requestWithFeedback(command)).ok;
  }
  function run(command: YoutubeCommand, onSaved?: () => void): void {
    request(command)
      .then(() => onSaved?.())
      .catch((error: unknown) => console.error('Draft request failed', error));
  }
  function attach(broadcast: DraftBroadcast, serviceId: string): void {
    setState({
      ...state,
      serviceId,
      broadcastId: broadcast.id,
      title: broadcast.title,
      description: '',
      privacy: broadcast.privacy,
      lifecycle: broadcast.lifecycle,
      link: `https://www.youtube.com/watch?v=${broadcast.id}`,
      studioChat: {status: 'off'},
      studioComments: {status: 'on'},
      studioReplay: {status: 'off'},
    });
  }
  return {
    state,
    reason: undefined,
    busy: false,
    request,
    requestWithFeedback,
    run,
    attach,
  };
}

function BroadcastList({
  onSelect,
}: {
  readonly onSelect: (broadcast: DraftBroadcast) => void;
}): JSX.Element {
  return (
    <div>
      {broadcasts.map(broadcast => (
        <div key={broadcast.id}>
          <Button onClick={() => onSelect(broadcast)}>{broadcast.title}</Button>{' '}
          {broadcast.time}{' '}
          {broadcast.privacy === 'public'
            ? '공개'
            : broadcast.privacy === 'private'
              ? '비공개'
              : '일부 공개'}{' '}
          예정
        </div>
      ))}
    </div>
  );
}

export function DraftYoutubeTab(): JSX.Element {
  const service = useOpenService(view => view.service);
  const readOnly = useOpenService(view => view.readOnly);
  const connection = useFakeYoutube();
  const actions = useBroadcastActions();
  const [dialog, setDialog] = useState(false);
  const [tab, setTab] = useState<'new' | 'existing'>('new');
  if (!service) {
    return (
      <Properties>
        <PropertyControl>예배를 먼저 여십시오.</PropertyControl>
      </Properties>
    );
  }
  const select = (broadcast: DraftBroadcast): void => {
    connection.attach(broadcast, service.id);
    setDialog(false);
  };
  const createForm = (
    <NewBroadcast
      service={service}
      state={connection.state}
      connection={connection}
      readOnly={readOnly}
      actions={actions}
    />
  );
  return (
    <Properties className={styles.tab}>
      <PropertyGroup title="방송 정보">
        {connection.state.broadcastId ? (
          <ExistingBroadcast
            service={service}
            state={connection.state}
            connection={connection}
            broadcastId={connection.state.broadcastId}
            actions={actions}
            onNew={() => undefined}
          />
        ) : (
          <>
            {attachDraft === 'b' ? (
              <PropertyControl>
                <Button onClick={() => setDialog(true)}>방송 선택</Button>
              </PropertyControl>
            ) : (
              createForm
            )}
            {attachDraft === 'a' ? (
              <PropertyControl>
                <Button onClick={() => setDialog(true)}>
                  기존 방송 불러오기
                </Button>
              </PropertyControl>
            ) : null}
            {attachDraft === 'c' ? (
              <PropertyControl>
                <BroadcastList onSelect={select} />
              </PropertyControl>
            ) : null}
            {dialog ? (
              <Dialog
                title="방송 선택"
                size="l"
                onCancel={() => setDialog(false)}
                primary={{label: '닫기', onSelect: () => setDialog(false)}}
                topBar={
                  attachDraft === 'b' ? (
                    <>
                      <Button onClick={() => setTab('new')}>새 방송</Button>
                      <Button onClick={() => setTab('existing')}>
                        기존 방송
                      </Button>
                    </>
                  ) : undefined
                }
              >
                {attachDraft === 'b' && tab === 'new' ? (
                  createForm
                ) : (
                  <BroadcastList onSelect={select} />
                )}
              </Dialog>
            ) : null}
          </>
        )}
      </PropertyGroup>
    </Properties>
  );
}
