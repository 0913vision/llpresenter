import {useState, type JSX} from 'react';
import {
  YOUTUBE_DESCRIPTION_MAX,
  YOUTUBE_TITLE_MAX,
  type BroadcastSettings,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {
  YoutubeEditRow,
  YoutubeSaveRow,
} from '@renderer/features/preferences/pages/YoutubeEditRow';
import {YoutubePrivacy} from '@renderer/features/preferences/pages/YoutubePrivacy';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {logFailure} from '@renderer/platform/logFailure';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {useShowToolTab} from '../showToolTab';
import {BroadcastButton} from './BroadcastButton';
import {broadcastMetadataReason} from './broadcastMetadata';
import styles from './YoutubeTab.module.css';

type Metadata = Pick<BroadcastSettings, 'title' | 'description' | 'privacy'>;

export function BroadcastMetadataForm({
  state,
  broadcastId,
  disabled,
  request,
}: {
  readonly state: YoutubeState;
  readonly broadcastId: string;
  readonly disabled: boolean;
  readonly request: ReturnType<typeof useYoutube>['requestWithFeedback'];
}): JSX.Element {
  const [edits, setEdits] = useState<Partial<Metadata>>({});
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{error?: string}>();
  const height = useShowToolTab(state => state.broadcastDescriptionHeight);
  const setHeight = useShowToolTab(
    state => state.setBroadcastDescriptionHeight,
  );
  const title = edits.title ?? state.title ?? '';
  const description = edits.description ?? state.description ?? '';
  const privacy = edits.privacy ?? state.privacy;
  const titleChanged = title !== (state.title ?? '');
  const descriptionChanged = description !== (state.description ?? '');
  const privacyChanged = privacy !== state.privacy;
  const changed = titleChanged || descriptionChanged || privacyChanged;
  const ended = state.lifecycle === 'complete';
  const locked =
    disabled ||
    pending ||
    ended ||
    state.title === undefined ||
    state.description === undefined ||
    state.privacy === undefined;

  function edit(change: Partial<Metadata>): void {
    setResult(undefined);
    setEdits(current => ({...current, ...change}));
  }

  async function save(): Promise<void> {
    if (locked || !changed || privacy === undefined) return;
    const error = broadcastMetadataReason(title, description);
    if (error) {
      setResult({error});
      return;
    }
    setPending(true);
    setResult(undefined);
    try {
      const reply = await request({
        kind: 'updateBroadcast',
        broadcastId,
        title: title.trim(),
        description,
        privacy,
      });
      if (reply.ok) {
        setEdits({});
        setResult({});
      } else {
        setResult({error: reply.reason ?? '방송 정보를 저장할 수 없습니다.'});
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <YoutubeEditRow
        label="방송 제목"
        changed={titleChanged}
        placement="tools"
      >
        {({controlId}) => (
          <TextField
            id={controlId}
            value={title}
            onChange={title => edit({title})}
            size="sm"
            maxLength={YOUTUBE_TITLE_MAX}
            disabled={locked}
            block
          />
        )}
      </YoutubeEditRow>
      <YoutubeEditRow
        label="방송 설명"
        changed={descriptionChanged}
        placement="tools"
        alignTop
      >
        {({controlId}) => (
          <TextArea
            id={controlId}
            resize={{height, label: '방송 설명 높이 조절', onChange: setHeight}}
            value={description}
            onChange={description => edit({description})}
            maxLength={YOUTUBE_DESCRIPTION_MAX}
            disabled={locked}
          />
        )}
      </YoutubeEditRow>
      <YoutubePrivacy
        value={privacy}
        onChange={privacy => edit({privacy})}
        changed={privacyChanged}
        disabled={locked}
        size="sm"
      />
      {!ended ? (
        <YoutubeSaveRow placement="tools">
          {result?.error !== undefined ? (
            <span role="alert" className={styles.saveFeedback}>
              <TruncatedText text={result.error} className={styles.error} />
            </span>
          ) : (
            <span role="status" className={styles.saveFeedback}>
              {result ? '방송 정보를 저장했습니다.' : ''}
            </span>
          )}
          <BroadcastButton
            size="sm"
            label="되돌리기"
            disabled={locked || !changed}
            onClick={() => {
              setEdits({});
              setResult(undefined);
            }}
          />
          <BroadcastButton
            size="sm"
            label="저장"
            disabled={locked || !changed}
            pending={pending}
            onClick={() => {
              save().catch((error: unknown) => {
                logFailure(
                  window.llp,
                  'Could not save YouTube metadata',
                  error,
                );
                setResult({error: '방송 정보를 저장할 수 없습니다.'});
              });
            }}
          />
        </YoutubeSaveRow>
      ) : null}
    </>
  );
}
