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

function broadcastLabel(broadcast: DraftBroadcast): string {
  const privacy =
    broadcast.privacy === 'public'
      ? '??'
      : broadcast.privacy === 'private'
        ? '???'
        : '?? ??';
  return `${broadcast.title}  ${broadcast.time}  ${privacy}  ${broadcast.lifecycle === 'live' ? '???' : '??'}`;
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
        <PropertyControl>??? ?? ????.</PropertyControl>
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
    />
  ) : null;
  const selected = broadcasts.find(broadcast => broadcast.id === choice);
  return (
    <Properties className={styles.tab}>
      <PropertyGroup title="?? ??">
        {attachDraft === 'a' ? (
          <>
            <PropertyRow label="??">
              {({controlId}) => (
                <div className={styles.draftChooser}>
                  <Button id={controlId} onClick={() => setOpen(!open)}>
                    {selected
                      ? selected.title
                      : choice === 'new'
                        ? '? ?? ???'
                        : '?? ??'}
                  </Button>
                  {open ? (
                    <div
                      className={styles.draftOptions}
                      role="listbox"
                      aria-label="??"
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
                        ? ?? ???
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
              <Button onClick={() => setDialog(true)}>?? ??</Button>
            </PropertyControl>
            {current ? existing : <PropertyValue label="??" value="?? ??" />}
          </>
        )}
      </PropertyGroup>
      {attachDraft === 'b' && dialog ? (
        <Dialog
          title="?? ??"
          size="l"
          onCancel={() => setDialog(false)}
          primary={
            tab === 'existing'
              ? {
                  label: '????',
                  disabled: !selected,
                  onSelect: () => {
                    if (selected) select(selected);
                  },
                }
              : {label: '??', onSelect: () => setDialog(false)}
          }
          topBar={
            <>
              <Button onClick={() => setTab('new')}>? ??</Button>
              <Button onClick={() => setTab('existing')}>?? ??</Button>
            </>
          }
        >
          {tab === 'new' ? (
            <Properties placement="window">{createForm}</Properties>
          ) : (
            <div role="listbox" aria-label="?? ??" className={styles.draftList}>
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
