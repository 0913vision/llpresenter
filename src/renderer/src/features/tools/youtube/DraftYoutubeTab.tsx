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
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Button} from '@renderer/ui/buttons/Button';
import {PanelTabs} from '@renderer/ui/panels/Panel';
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
    title: '주일 예배 (예시)',
    description: '주일 예배 방송 설명 (예시)',
    time: '12월 20일 오전 10:00',
    privacy: 'public',
    lifecycle: 'ready',
  },
  {
    id: 'draft-two',
    title: '수요 예배 (예시)',
    description: '수요 예배 방송 설명 (예시)',
    time: '12월 21일 오후 2:00',
    privacy: 'unlisted',
    lifecycle: 'ready',
  },
  {
    id: 'draft-three',
    title: '새벽 기도 (예시)',
    description: '새벽 기도 방송 설명 (예시)',
    time: '12월 22일 오후 7:00',
    privacy: 'private',
    lifecycle: 'live',
  },
] as const;
type DraftBroadcast = (typeof broadcasts)[number];

function useFakeYoutube(onCreate: () => void) {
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
      onCreate();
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
      description: broadcast.description,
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

function broadcastLabel(broadcast: DraftBroadcast): string {
  const privacy =
    broadcast.privacy === 'public'
      ? '공개'
      : broadcast.privacy === 'private'
        ? '비공개'
        : '일부 공개';
  return `${broadcast.title}  ${broadcast.time}  ${privacy}  ${broadcast.lifecycle === 'live' ? '라이브' : '예정'}`;
}

export function DraftYoutubeTab(): JSX.Element {
  const service = useOpenService(view => view.service);
  const readOnly = useOpenService(view => view.readOnly);
  const [dialog, setDialog] = useState(false);
  const [tab, setTab] = useState<'new' | 'existing'>('new');
  const [choice, setChoice] = useState('');
  const [open, setOpen] = useState(false);
  const connection = useFakeYoutube(() => {
    setChoice('draft-created');
    setDialog(false);
  });
  const actions = useBroadcastActions();
  if (!service) {
    return (
      <Properties>
        <PropertyControl>예배를 먼저 여십시오.</PropertyControl>
      </Properties>
    );
  }
  const select = (broadcast: DraftBroadcast): void => {
    connection.attach(broadcast, service.id);
    setChoice(broadcast.id);
    setDialog(false);
    setOpen(false);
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
  const current = connection.state.broadcastId;
  const existing = current ? (
    <ExistingBroadcast
      key={current}
      service={service}
      state={connection.state}
      connection={connection}
      broadcastId={current}
      actions={actions}
      onNew={() => setChoice('new')}
      compact={attachDraft === 'b'}
    />
  ) : null;
  const selected = broadcasts.find(broadcast => broadcast.id === choice);
  return (
    <Properties className={styles.tab}>
      <PropertyGroup title="방송 정보">
        {attachDraft === 'a' ? (
          <>
            <PropertyRow label="방송">
              {({controlId}) => (
                <div className={styles.draftChooser}>
                  <Button id={controlId} onClick={() => setOpen(!open)}>
                    {selected
                      ? selected.title
                      : choice === 'draft-created'
                        ? (connection.state.title ?? '방송')
                        : choice === 'new'
                          ? '새 방송 만들기'
                          : '방송 선택'}
                  </Button>
                  {open ? (
                    <div
                      className={styles.draftOptions}
                      role="listbox"
                      aria-label="방송"
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={choice === 'new'}
                        onClick={() => {
                          setChoice('new');
                          setOpen(false);
                        }}
                      >
                        새 방송 만들기
                      </button>
                      {broadcasts.map(broadcast => (
                        <button
                          type="button"
                          role="option"
                          aria-selected={choice === broadcast.id}
                          key={broadcast.id}
                          onClick={() => select(broadcast)}
                        >
                          {broadcastLabel(broadcast)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </PropertyRow>
            {choice === 'new' ? createForm : existing}
          </>
        ) : (
          <>
            <PropertyControl>
              <Button onClick={() => setDialog(true)}>방송 설정</Button>
            </PropertyControl>
            {current ? (
              existing
            ) : (
              <PropertyValue label="상태" value="방송 없음" />
            )}
          </>
        )}
      </PropertyGroup>
      {attachDraft === 'b' && dialog ? (
        <Dialog
          title="방송 설정"
          size="l"
          onCancel={() => setDialog(false)}
          primary={
            tab === 'existing'
              ? {
                  label: '불러오기',
                  disabled: !selected,
                  onSelect: () => {
                    if (selected) select(selected);
                  },
                }
              : {label: '닫기', onSelect: () => setDialog(false)}
          }
          topBar={
            <PanelTabs
              tabs={[
                {value: 'new', label: '새 방송'},
                {value: 'existing', label: '기존 방송'},
              ]}
              value={tab}
              onChange={setTab}
            />
          }
        >
          {tab === 'new' ? (
            <Properties placement="window">{createForm}</Properties>
          ) : (
            <div
              role="listbox"
              aria-label="기존 방송"
              className={styles.draftList}
            >
              {broadcasts.map(broadcast => (
                <button
                  type="button"
                  role="option"
                  aria-selected={choice === broadcast.id}
                  key={broadcast.id}
                  onClick={() => setChoice(broadcast.id)}
                >
                  {broadcastLabel(broadcast)}
                </button>
              ))}
            </div>
          )}
        </Dialog>
      ) : null}
    </Properties>
  );
}
