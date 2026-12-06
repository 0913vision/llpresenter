import {useEffect, useRef, useState, type JSX} from 'react';
import {
  DEFAULT_BROADCAST_DETAILS,
  type BroadcastDetails,
} from '@core/schema/youtube/youtube';
import {
  THUMBNAIL_MAX_BYTES,
  type YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';
import {Button} from '@renderer/ui/buttons/Button';
import {Checkbox} from '@renderer/ui/choices/Checkbox';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {
  PropertyControl,
  PropertyGroup,
  PropertyRow,
  PropertyValue,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import type {PreparedYoutubePage} from './prepareYoutubePage';
import type {useYoutube} from './useYoutube';
import {youtubeTemplateDraftMode} from './youtubeDraftMode';
import styles from './YoutubePage.module.css';

const LATENCIES = [
  {value: 'normal', label: '기본'},
  {value: 'low', label: '짧음'},
  {value: 'ultraLow', label: '매우 짧음'},
] as const;
const CHECKS = [
  ['madeForKids', '아동용 영상인가요?'],
  ['autoStart', '자동 시작 사용'],
  ['autoStop', '자동 중단 사용'],
  ['dvr', 'DVR 사용'],
] as const;

type Connection = ReturnType<typeof useYoutube>;

export function YoutubeDefaults({
  connection,
  prepared,
}: {
  readonly connection: Connection;
  readonly prepared?: PreparedYoutubePage | undefined;
}): JSX.Element {
  const {state, busy, run} = connection;
  const details = state?.details ?? DEFAULT_BROADCAST_DETAILS;
  const disabled = busy || !state;
  const save = (changes: Partial<BroadcastDetails>): void => {
    run({kind: 'saveDetails', details: changes});
  };
  return (
    <PropertyGroup title="방송 설정">
      <PropertyRow label="카테고리">
        {ids => (
          <CategorySelect
            key={
              state?.signedIn ? (state.clientId ?? 'signed-in') : 'signed-out'
            }
            ids={ids}
            state={state}
            prepared={prepared}
            disabled={disabled}
            onChange={category => save({category})}
          />
        )}
      </PropertyRow>
      <PropertyRow label="지연 시간">
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            options={LATENCIES}
            menuLabel="지연 시간"
            value={details.latency}
            onChange={latency => save({latency})}
            disabled={disabled}
            block={youtubeTemplateDraftMode !== undefined}
          />
        )}
      </PropertyRow>
      {CHECKS.map(([key, label]) => (
        <PropertyRow key={key} label={label}>
          {({controlId}) => (
            <Checkbox
              id={controlId}
              checked={details[key]}
              disabled={disabled}
              onChange={checked => save({[key]: checked})}
            />
          )}
        </PropertyRow>
      ))}
      <YoutubeThumbnail connection={connection} />
    </PropertyGroup>
  );
}

function CategorySelect({
  ids,
  state,
  prepared,
  disabled,
  onChange,
}: {
  readonly ids: PropertyControlIds;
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
  const value = state?.details?.category ?? DEFAULT_BROADCAST_DETAILS.category;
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

function readThumbnail(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = reader.result;
      if (typeof value === 'string') {
        resolve(value.slice(value.indexOf(',') + 1));
      } else reject(new Error('Missing thumbnail data'));
    };
    reader.onerror = () => reject(new Error('Could not read the thumbnail'));
    reader.readAsDataURL(file);
  });
}

function YoutubeThumbnail({
  connection,
}: {
  readonly connection: Connection;
}): JSX.Element {
  const {state, busy, run} = connection;
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [reading, setReading] = useState(false);
  function save(file: File): void {
    const mime = file.type;
    if (
      (mime !== 'image/png' && mime !== 'image/jpeg') ||
      file.size === 0 ||
      file.size > THUMBNAIL_MAX_BYTES
    ) {
      setError(
        '미리보기 이미지로 2MB 이하의 PNG 또는 JPEG 파일을 선택하십시오.',
      );
      return;
    }
    setError(undefined);
    setReading(true);
    readThumbnail(file).then(
      data => {
        setReading(false);
        if (input.current) {
          run({
            kind: 'saveThumbnail',
            thumbnail: {name: file.name, data, mime},
          });
        }
      },
      (cause: unknown) => {
        logFailure(window.llp, 'Could not read the YouTube thumbnail', cause);
        setError('미리보기 이미지를 열지 못했습니다.');
        setReading(false);
      },
    );
  }
  return (
    <>
      <PropertyValue
        label="미리보기"
        value={state?.thumbnailName ?? '없음'}
        action={
          <div className={styles.actions}>
            <input
              type="file"
              ref={input}
              hidden
              accept="image/png,image/jpeg"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) save(file);
              }}
            />
            <Button
              size="md"
              disabled={busy || reading || !state}
              onClick={() => input.current?.click()}
            >
              이미지 선택
            </Button>
            {state?.thumbnailName ? (
              <Button
                size="md"
                disabled={busy || reading}
                onClick={() => {
                  run({kind: 'saveThumbnail', thumbnail: null});
                }}
              >
                삭제
              </Button>
            ) : null}
          </div>
        }
      />
      {error ? (
        <div className={styles.standalone}>
          <PropertyControl>
            <span role="alert" className={styles.error}>
              {error}
            </span>
          </PropertyControl>
        </div>
      ) : null}
    </>
  );
}
