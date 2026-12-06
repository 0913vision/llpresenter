import {useRef, useState, type JSX} from 'react';
import {
  DEFAULT_BROADCAST_DETAILS,
  type BroadcastDetails,
} from '@core/schema/youtube/youtube';
import {
  THUMBNAIL_MAX_BYTES,
  type YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {Button} from '@renderer/ui/buttons/Button';
import type {SelectOption} from '@renderer/ui/choices/SelectMenu';
import {Switch} from '@renderer/ui/choices/Switch';
import {PropertyGroup, PropertyValue} from '@renderer/ui/panels/PropertyRow';
import {YoutubeDraftForm} from './YoutubeDraftForm';
import {YoutubeDraftSelect} from './YoutubeDraftSelect';
import type {YoutubeDraftMode} from './youtubeDraftMode';
import styles from './YoutubeDraftForm.module.css';

interface OptionValues extends BroadcastDetails {
  readonly thumbnail: string;
  readonly captions: 'disabled' | 'embedded' | 'http';
  readonly recordFromStart: boolean;
  readonly embed: boolean;
}

const LATENCIES = [
  {value: 'normal', label: '기본'},
  {value: 'low', label: '짧음'},
  {value: 'ultraLow', label: '매우 짧음'},
] as const;
const CAPTIONS = [
  {value: 'disabled', label: '사용 안 함'},
  {value: 'embedded', label: '영상에 포함'},
  {value: 'http', label: 'HTTP 전송'},
] as const;
const SWITCHES = [
  ['madeForKids', '아동용 영상인가요?'],
  ['autoStart', '자동 시작 사용'],
  ['autoStop', '자동 중단 사용'],
  ['dvr', 'DVR 사용'],
  ['recordFromStart', '시작부터 녹화'],
  ['embed', '퍼가기 허용'],
] as const;

function optionReason(
  values: OptionValues,
  saved: OptionValues,
  state: YoutubeState,
): string | undefined {
  if (values.latency === 'ultraLow' && values.captions !== 'disabled') {
    return '매우 짧은 지연 시간에서는 자막을 사용할 수 없습니다.';
  }
  if (!state.broadcastId) return undefined;
  if (saved.thumbnail && !values.thumbnail) {
    return '현재 방송의 미리보기 이미지는 삭제할 수 없습니다.';
  }
  if (
    state.lifecycle !== 'created' &&
    state.lifecycle !== 'ready' &&
    (values.latency !== saved.latency ||
      values.captions !== saved.captions ||
      values.autoStart !== saved.autoStart ||
      values.recordFromStart !== saved.recordFromStart)
  ) {
    return '현재 방송 상태에서는 이 설정을 변경할 수 없습니다.';
  }
  return undefined;
}

export function YoutubeOptionsDraft({
  mode,
  state,
  disabled,
}: {
  readonly mode: YoutubeDraftMode;
  readonly state: YoutubeState;
  readonly disabled: boolean;
}): JSX.Element {
  const initialValues: OptionValues = {
    ...DEFAULT_BROADCAST_DETAILS,
    ...state.details,
    thumbnail: state.thumbnailName ?? '',
    captions: 'disabled',
    recordFromStart: true,
    embed: true,
  };
  const categories = (state.categories ?? []).map(({id, title}) => ({
    value: id,
    label: title,
  }));
  const target = state.broadcastId
    ? `‘${state.title ?? state.broadcastId}’ 및 새 방송 기본값`
    : '새 방송 기본값';
  return (
    <PropertyGroup title="방송 설정">
      <PropertyValue label="적용 대상" value={target} />
      <YoutubeDraftForm
        mode={mode}
        initialValues={initialValues}
        disabled={disabled}
        size="md"
        commit={(values, saved) => {
          const reason = optionReason(values, saved, state);
          return reason ? {reason} : {values};
        }}
      >
        {({values, row, change, finish}) => {
          function choice<K extends 'category' | 'latency' | 'captions'>(
            key: K,
            label: string,
            options: ReadonlyArray<SelectOption<OptionValues[K]>>,
          ): JSX.Element {
            return row(key, {label}, ids => (
              <YoutubeDraftSelect
                ids={ids}
                label={label}
                options={options}
                value={values[key]}
                size="md"
                disabled={disabled || options.length === 0}
                onChange={value => change(key, value)}
                onFinish={() => finish(key)}
              />
            ));
          }
          return (
            <>
              {choice('category', '카테고리', categories)}
              {row('thumbnail', {label: '미리보기'}, ({controlId}) => (
                <DraftThumbnail
                  id={controlId}
                  value={values.thumbnail}
                  disabled={disabled}
                  onChange={value => {
                    change('thumbnail', value);
                    finish('thumbnail', value);
                  }}
                />
              ))}
              {choice('latency', '지연 시간', LATENCIES)}
              {choice('captions', '자막', CAPTIONS)}
              {SWITCHES.map(([key, label]) =>
                row(key, {label}, ({controlId}) => (
                  <Switch
                    id={controlId}
                    checked={values[key]}
                    disabled={disabled}
                    onChange={checked => change(key, checked)}
                    onBlur={() => finish(key)}
                  />
                )),
              )}
            </>
          );
        }}
      </YoutubeDraftForm>
    </PropertyGroup>
  );
}

function DraftThumbnail({
  id,
  value,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}): JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  return (
    <span className={styles.thumbnail}>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg"
        disabled={disabled}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          if (
            (file.type !== 'image/png' && file.type !== 'image/jpeg') ||
            file.size === 0 ||
            file.size > THUMBNAIL_MAX_BYTES
          ) {
            setError('2MB 이하의 PNG 또는 JPEG 이미지를 선택하십시오.');
            return;
          }
          setError(undefined);
          onChange(file.name);
        }}
      />
      <span>{value || '없음'}</span>
      <Button
        id={id}
        size="md"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        이미지 선택
      </Button>
      {value ? (
        <Button
          size="md"
          disabled={disabled}
          onClick={() => {
            setError(undefined);
            onChange('');
          }}
        >
          삭제
        </Button>
      ) : null}
      {error ? (
        <span role="alert" className={styles.failure}>
          {error}
        </span>
      ) : null}
    </span>
  );
}
