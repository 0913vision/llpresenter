import {useEffect, useState, type JSX} from 'react';
import {
  DEFAULT_BROADCAST_DETAILS,
  DEFAULT_UNLIST_REPLAY,
  DEFAULT_YOUTUBE_COMMENTS,
  DEFAULT_YOUTUBE_LICENSE,
  UNLIST_REPLAY_LABEL,
  type BroadcastDetails,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {Switch} from '@renderer/ui/choices/Switch';
import {
  PropertyGroup,
  PropertyValue,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import type {PreparedYoutubePage} from './prepareYoutubePage';
import type {useYoutube} from './useYoutube';
import {YoutubeEditRow, YoutubeSaveRow} from './YoutubeEditRow';
import {readYoutubeThumbnail, YoutubeThumbnail} from './YoutubeThumbnail';
import styles from './YoutubePage.module.css';

const LATENCIES = [
  {value: 'normal', label: '기본'},
  {value: 'low', label: '짧음'},
  {value: 'ultraLow', label: '매우 짧음'},
] as const;
const CAPTIONS = [
  {value: 'closedCaptionsDisabled', label: '사용 안 함'},
  {value: 'closedCaptionsEmbedded', label: '영상에 포함'},
  {value: 'closedCaptionsHttpPost', label: 'HTTP 전송'},
] as const;
const LICENSES = [
  {value: 'youtube', label: '표준 YouTube 라이선스'},
  {value: 'creativeCommon', label: '크리에이티브 커먼즈 - 저작자 표시'},
] as const;
const COMMENTS = [
  {value: 'on', label: '켜짐'},
  {value: 'off', label: '꺼짐'},
] as const;
const SWITCHES = [
  ['madeForKids', '아동용 영상인가요?'],
  ['autoStart', '자동 시작 사용'],
  ['autoStop', '자동 중단 사용'],
  ['dvr', 'DVR 사용'],
  ['unlistReplay', UNLIST_REPLAY_LABEL],
  ['embed', '퍼가기 허용'],
] as const;
const OPTION_KEYS = [
  'category',
  'latency',
  'captions',
  'comments',
  'license',
  ...SWITCHES.map(([key]) => key),
] as const;

type Connection = ReturnType<typeof useYoutube>;
interface DefaultsProps {
  readonly connection: Connection;
  readonly prepared?: PreparedYoutubePage | undefined;
}

function changedOptions(
  edits: Partial<BroadcastDetails>,
  saved: BroadcastDetails,
): Partial<BroadcastDetails> {
  return Object.fromEntries(
    OPTION_KEYS.filter(
      key => edits[key] !== undefined && edits[key] !== saved[key],
    ).map(key => [key, edits[key]] as const),
  );
}

export function YoutubeDefaults(props: DefaultsProps): JSX.Element {
  const {state} = props.connection;
  const broadcastId = state?.signedIn ? (state.broadcastId ?? null) : null;
  const key = state?.signedIn
    ? JSON.stringify([state.clientId, broadcastId])
    : 'signed-out';
  return <BroadcastOptions key={key} {...props} broadcastId={broadcastId} />;
}

function BroadcastOptions({
  connection,
  prepared,
  broadcastId,
}: DefaultsProps & {readonly broadcastId: string | null}): JSX.Element {
  const {state, busy, requestWithFeedback} = connection;
  const [edits, setEdits] = useState<Partial<BroadcastDetails>>({});
  const [thumbnail, setThumbnail] = useState<File | null>();
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{error?: string}>();
  const saved: BroadcastDetails = {
    captions: 'closedCaptionsDisabled',
    embed: true,
    comments: DEFAULT_YOUTUBE_COMMENTS,
    unlistReplay: DEFAULT_UNLIST_REPLAY,
    license: DEFAULT_YOUTUBE_LICENSE,
    ...(state?.details ?? DEFAULT_BROADCAST_DETAILS),
  };
  const values = {...saved, ...edits};
  const changes = changedOptions(edits, saved);
  const changed = Object.keys(changes).length > 0;
  const thumbnailChanged = thumbnail !== undefined;
  const dirty = changed || thumbnailChanged;
  const disabled = busy || saving || !state;
  const target =
    broadcastId === null
      ? '새 방송 기본값'
      : `‘${state?.title ?? broadcastId}’ 및 새 방송 기본값`;

  function change(value: Partial<BroadcastDetails>): void {
    setEdits(previous => ({...previous, ...value}));
    setResult(undefined);
  }

  async function save(): Promise<void> {
    if (disabled || !dirty) return;
    setSaving(true);
    setResult(undefined);
    try {
      const image =
        thumbnail instanceof File
          ? await readYoutubeThumbnail(thumbnail)
          : thumbnail;
      const reply = await requestWithFeedback({
        kind: 'saveBroadcastOptions',
        broadcastId,
        ...(changed ? {details: changes} : {}),
        ...(image !== undefined ? {thumbnail: image} : {}),
      });
      if (reply.ok || reply.thumbnailSaved) setThumbnail(undefined);
      if (reply.ok) {
        setEdits({});
        setResult({});
      } else {
        setEdits(changedOptions(changes, reply.state?.details ?? saved));
        setResult({error: reply.reason ?? '방송 설정을 저장하지 못했습니다.'});
      }
    } catch (cause) {
      logFailure(window.llp, 'Could not read the YouTube thumbnail', cause);
      setResult({error: '미리보기 이미지를 열지 못했습니다.'});
    } finally {
      setSaving(false);
    }
  }

  return (
    <PropertyGroup title="방송 설정">
      <PropertyValue label="적용 대상" value={target} />
      <YoutubeEditRow label="카테고리" changed={changes.category !== undefined}>
        {ids => (
          <CategorySelect
            ids={ids}
            value={values.category}
            state={state}
            prepared={prepared}
            disabled={disabled}
            onChange={category => change({category})}
          />
        )}
      </YoutubeEditRow>
      <YoutubeThumbnail
        name={thumbnail === undefined ? state?.thumbnailName : thumbnail?.name}
        changed={thumbnailChanged}
        disabled={disabled}
        onChange={file => {
          setThumbnail(
            file === null && !state?.thumbnailName ? undefined : file,
          );
          setResult(undefined);
        }}
      />
      <YoutubeEditRow label="지연 시간" changed={changes.latency !== undefined}>
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            options={LATENCIES}
            menuLabel="지연 시간"
            value={values.latency}
            onChange={latency => change({latency})}
            disabled={disabled}
            block
          />
        )}
      </YoutubeEditRow>
      <YoutubeEditRow label="자막" changed={changes.captions !== undefined}>
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            options={CAPTIONS}
            menuLabel="자막"
            value={values.captions}
            onChange={captions => change({captions})}
            disabled={disabled}
            block
          />
        )}
      </YoutubeEditRow>
      {SWITCHES.map(([key, label]) => (
        <YoutubeEditRow
          key={key}
          label={label}
          changed={changes[key] !== undefined}
        >
          {({controlId}) => (
            <Switch
              id={controlId}
              checked={values[key] ?? false}
              disabled={disabled}
              onChange={checked => change({[key]: checked})}
            />
          )}
        </YoutubeEditRow>
      ))}
      <YoutubeEditRow label="댓글" changed={changes.comments !== undefined}>
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            options={COMMENTS}
            menuLabel="댓글"
            value={values.comments ? 'on' : 'off'}
            onChange={value => change({comments: value === 'on'})}
            disabled={disabled}
            block
          />
        )}
      </YoutubeEditRow>
      <YoutubeEditRow label="라이선스" changed={changes.license !== undefined}>
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            menuLabel="라이선스"
            options={LICENSES}
            value={values.license}
            onChange={license => change({license})}
            disabled={disabled}
            block
          />
        )}
      </YoutubeEditRow>
      <YoutubeSaveRow>
        {result?.error !== undefined ? (
          <span role="alert" className={styles.error}>
            {result.error}
          </span>
        ) : (
          <span role="status">{result ? '저장했습니다.' : ''}</span>
        )}
        <Button
          size="md"
          disabled={disabled || !dirty}
          onClick={() => {
            setEdits({});
            setThumbnail(undefined);
            setResult(undefined);
          }}
        >
          되돌리기
        </Button>
        <Button
          size="md"
          aria-busy={saving || undefined}
          disabled={disabled || !dirty}
          onClick={() => {
            save().catch((error: unknown) =>
              logFailure(window.llp, 'Could not save YouTube options', error),
            );
          }}
        >
          저장
        </Button>
      </YoutubeSaveRow>
    </PropertyGroup>
  );
}

function CategorySelect({
  ids,
  value,
  state,
  prepared,
  disabled,
  onChange,
}: {
  readonly ids: PropertyControlIds;
  readonly value: string;
  readonly state: YoutubeState | undefined;
  readonly prepared: PreparedYoutubePage | undefined;
  readonly disabled: boolean;
  readonly onChange: (category: string) => void;
}): JSX.Element {
  const signedIn = state?.signedIn === true;
  const [categories, setCategories] = useState<YoutubeState['categories']>(
    prepared?.categories,
  );
  useEffect(() => {
    const api = window.llp?.youtube;
    if (!api || !signedIn) return undefined;
    let generation = 0;
    const clear = (): void => {
      generation += 1;
      setCategories(undefined);
    };
    const refresh = (): void => {
      const current = ++generation;
      api.command({kind: 'listCategories'}).then(
        reply => {
          if (current === generation) {
            setCategories(reply.ok ? reply.state.categories : undefined);
          }
        },
        (cause: unknown) => {
          if (current !== generation) return;
          setCategories(undefined);
          logFailure(window.llp, 'Could not load YouTube categories', cause);
        },
      );
    };
    if (navigator.onLine && !prepared) refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', clear);
    return () => {
      generation += 1;
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', clear);
    };
  }, [signedIn, prepared]);
  const name =
    categories?.find(category => category.id === value)?.title ??
    state?.categoryName ??
    '';
  return (
    <SelectMenu
      id={ids.controlId}
      aria-labelledby={ids.labelId}
      menuLabel="카테고리"
      options={(categories ?? []).map(({id, title}) => ({
        value: id,
        label: title,
      }))}
      value={value}
      valueText={name}
      disabled={disabled || !signedIn || !categories?.length}
      onChange={onChange}
      block
    />
  );
}
