import {useRef, useState, type JSX} from 'react';
import {
  THUMBNAIL_MAX_BYTES,
  type YoutubeThumbnail as Thumbnail,
} from '@core/schema/youtube/youtubeIpc';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyValue} from '@renderer/ui/panels/PropertyRow';
import {YoutubeChanged} from './YoutubeEditRow';
import styles from './YoutubePage.module.css';

const INVALID_IMAGE =
  '미리보기 이미지로 2MB 이하의 PNG 또는 JPEG 파일을 선택하십시오.';

function imageMime(file: File): Thumbnail['mime'] | undefined {
  if (
    file.size === 0 ||
    file.size > THUMBNAIL_MAX_BYTES ||
    file.name.length > 255
  ) {
    return undefined;
  }
  return file.type === 'image/png' || file.type === 'image/jpeg'
    ? file.type
    : undefined;
}

export function readYoutubeThumbnail(file: File): Promise<Thumbnail> {
  const mime = imageMime(file);
  if (!mime) return Promise.reject(new Error(INVALID_IMAGE));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = reader.result;
      if (typeof value === 'string') {
        resolve({
          name: file.name,
          mime,
          data: value.slice(value.indexOf(',') + 1),
        });
      } else reject(new Error('Missing thumbnail data'));
    };
    reader.onerror = () => reject(new Error('Could not read the thumbnail'));
    reader.readAsDataURL(file);
  });
}

export function YoutubeThumbnail({
  name,
  changed,
  disabled,
  onChange,
}: {
  readonly name: string | undefined;
  readonly changed: boolean;
  readonly disabled: boolean;
  readonly onChange: (file: File | null) => void;
}): JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  return (
    <PropertyValue
      label="미리보기"
      value={name ?? '없음'}
      action={
        <div className={styles.actions}>
          <input
            type="file"
            ref={input}
            hidden
            accept="image/png,image/jpeg"
            disabled={disabled}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file === undefined) return;
              if (!imageMime(file)) {
                setError(INVALID_IMAGE);
                return;
              }
              setError(undefined);
              onChange(file);
            }}
          />
          {error ? (
            <span role="alert" className={styles.error}>
              {error}
            </span>
          ) : null}
          {changed ? <YoutubeChanged /> : null}
          <Button
            size="md"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            이미지 선택…
          </Button>
          {name ? (
            <Button
              size="md"
              disabled={disabled}
              onClick={() => {
                setError(undefined);
                onChange(null);
              }}
            >
              삭제
            </Button>
          ) : null}
        </div>
      }
    />
  );
}
