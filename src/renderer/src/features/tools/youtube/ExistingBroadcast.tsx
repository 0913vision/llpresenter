import {useState, type JSX} from 'react';
import type {Service} from '@core/schema/services/service';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {
  broadcastLabels,
  streamHealthLabels,
} from '@core/schema/youtube/youtube';
import {fillShareTemplate} from '@core/youtube';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {YoutubePrivacy} from '@renderer/features/preferences/pages/YoutubePrivacy';
import {logFailure} from '@renderer/platform/logFailure';
import {Button} from '@renderer/ui/buttons/Button';
import {TextField} from '@renderer/ui/fields/TextField';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {
  PropertyControl,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {invalidMetadata} from './broadcastMetadata';
import {worshipSnapshot} from './worshipSnapshot';
import styles from './YoutubeTab.module.css';

function MetadataRows({
  title,
  description,
  setTitle,
  setDescription,
  disabled,
}: {
  readonly title: string;
  readonly description: string;
  readonly setTitle: (value: string) => void;
  readonly setDescription: (value: string) => void;
  readonly disabled: boolean;
}): JSX.Element {
  return (
    <>
      <PropertyRow label="방송 제목">
        {({controlId}) => (
          <TextField
            id={controlId}
            size="sm"
            value={title}
            onChange={setTitle}
            disabled={disabled}
            maxLength={100}
            block
          />
        )}
      </PropertyRow>
      <PropertyRow label="방송 설명" alignTop>
        {({controlId}) => (
          <TextArea
            id={controlId}
            rows={2}
            value={description}
            onChange={setDescription}
            disabled={disabled}
            maxLength={5000}
          />
        )}
      </PropertyRow>
    </>
  );
}

export function ExistingBroadcast({
  service,
  state,
  connection,
  broadcastId,
  onNew,
}: {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly broadcastId: string;
  readonly onNew: () => void;
}): JSX.Element {
  const {run, busy} = connection;
  const [confirm, setConfirm] = useState(false);
  const [titleEdit, setTitle] = useState<string>();
  const [descriptionEdit, setDescription] = useState<string>();
  const [copyFailed, setCopyFailed] = useState(false);
  const lifecycle = state.lifecycle ?? 'created';
  const ended = lifecycle === 'complete';
  const title = titleEdit ?? state.title ?? '';
  const description = descriptionEdit ?? state.description ?? '';
  const canUpdate =
    state.title !== undefined &&
    state.description !== undefined &&
    state.privacy !== undefined;
  const dirty = title !== state.title || description !== state.description;
  const link = state.link;
  const transition = (action: 'start' | 'stop'): void => {
    run({kind: 'transitionBroadcast', broadcastId, action});
  };

  function copy(text: string): void {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopyFailed(false);
      },
      (error: unknown) => {
        logFailure(window.llp, 'Could not copy the YouTube link', error);
        setCopyFailed(true);
      },
    );
  }

  return (
    <>
      <MetadataRows
        {...{title, description}}
        setTitle={setTitle}
        setDescription={setDescription}
        disabled={busy || ended || !canUpdate}
      />
      <YoutubePrivacy
        value={state.privacy}
        disabled={busy || ended || state.privacy === undefined}
        size="sm"
        onChange={privacy => {
          run({kind: 'updatePrivacy', broadcastId, privacy});
        }}
      />
      {dirty && canUpdate && !ended ? (
        <PropertyRow label="방송 정보">
          {({controlId}) => (
            <Button
              id={controlId}
              aria-label="저장"
              size="sm"
              disabled={busy || invalidMetadata(title, description)}
              onClick={() => {
                if (state.privacy) {
                  run(
                    {
                      kind: 'updateBroadcast',
                      broadcastId,
                      title: title.trim(),
                      description,
                      privacy: state.privacy,
                    },
                    () => {
                      setTitle(undefined);
                      setDescription(undefined);
                    },
                  );
                }
              }}
            >
              저장
            </Button>
          )}
        </PropertyRow>
      ) : null}
      <PropertyValue
        label="방송 링크"
        value={link ?? ''}
        action={
          <span className={styles.actions}>
            {link ? (
              <Button size="sm" onClick={() => copy(link)}>
                복사
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={!link}
              onClick={() => {
                if (!link) return;
                const snapshot = worshipSnapshot(service, new Date());
                copy(
                  fillShareTemplate(service.youtube?.kakaoMessage ?? '', {
                    ...snapshot,
                    broadcastLink: link,
                  }),
                );
              }}
            >
              카톡 링크 복사
            </Button>
          </span>
        }
      />
      {copyFailed ? (
        <PropertyControl>
          <span role="alert">링크를 복사하지 못했습니다.</span>
        </PropertyControl>
      ) : null}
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
          ended ? (
            <Button
              id={controlId}
              aria-label="새 방송"
              size="sm"
              onClick={onNew}
            >
              새 방송
            </Button>
          ) : (
            <div id={controlId} className={styles.actions}>
              <Button
                size="sm"
                variant="primary"
                disabled={
                  busy ||
                  !state.lifecycle ||
                  lifecycle === 'live' ||
                  lifecycle === 'liveStarting' ||
                  lifecycle === 'testStarting'
                }
                onClick={() => transition('start')}
              >
                방송 시작
              </Button>
              <Button
                size="sm"
                disabled={
                  busy || (lifecycle !== 'live' && lifecycle !== 'testing')
                }
                onClick={() => setConfirm(true)}
              >
                방송 중단
              </Button>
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
