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
import {BroadcastButton} from './BroadcastButton';
import type {BroadcastActions} from './useBroadcastActions';
import {TextField} from '@renderer/ui/fields/TextField';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {PropertyRow, PropertyValue} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import type {YoutubeDraftMode} from '@renderer/features/preferences/pages/youtubeDraftMode';
import {BroadcastEditDraft} from './BroadcastEditDraft';
import {invalidMetadata} from './broadcastMetadata';
import {worshipSnapshot} from '@renderer/features/preferences/pages/worshipSnapshot';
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
            className={styles.compactText}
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
  actions,
  onNew,
  draftMode,
  onDraftTitleSaved,
}: {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly broadcastId: string;
  readonly actions: BroadcastActions;
  readonly onNew: () => void;
  readonly draftMode?: YoutubeDraftMode | undefined;
  readonly onDraftTitleSaved: (title: string) => void;
}): JSX.Element {
  const {request} = connection;
  const {pending, perform, copied} = actions;
  const busy = connection.busy || pending !== undefined;
  const [confirm, setConfirm] = useState(false);
  const [titleEdit, setTitle] = useState<string>();
  const [descriptionEdit, setDescription] = useState<string>();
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
      {draftMode ? (
        <BroadcastEditDraft
          mode={draftMode}
          state={state}
          disabled={busy || ended || !canUpdate}
          onTitleSaved={onDraftTitleSaved}
        />
      ) : (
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
              perform(
                'privacy',
                () => request({kind: 'updatePrivacy', broadcastId, privacy}),
                {success: '공개 범위를 변경했습니다.'},
              );
            }}
          />
          {(dirty || pending === 'saveMetadata') && canUpdate && !ended ? (
            <PropertyRow label="방송 정보">
              {({controlId}) => (
                <BroadcastButton
                  id={controlId}
                  label="저장"
                  pending={pending === 'saveMetadata'}
                  disabled={busy || invalidMetadata(title, description)}
                  onClick={() => {
                    const {privacy} = state;
                    if (!privacy) return;
                    perform(
                      'saveMetadata',
                      async () => {
                        const saved = await request({
                          kind: 'updateBroadcast',
                          broadcastId,
                          title: title.trim(),
                          description,
                          privacy,
                        });
                        if (saved) {
                          setTitle(undefined);
                          setDescription(undefined);
                        }
                        return saved;
                      },
                      {success: '방송 정보를 저장했습니다.'},
                    );
                  }}
                />
              )}
            </PropertyRow>
          ) : null}
        </>
      )}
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
                variant={draftMode === 'a' ? 'secondary' : 'primary'}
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
