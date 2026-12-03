import {readFile, stat} from 'node:fs/promises';
import {
  parseYoutubePreferences,
  THUMBNAIL_MAX_BYTES,
  type YoutubePreferences,
  type YoutubeThumbnail,
} from '@core/schema/youtube/youtubeIpc';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import {writeFileAtomically} from '../base/files/atomicWrite';
import {YoutubeError} from './failure';

const MAX_FILE_BYTES = 4 * Math.ceil(THUMBNAIL_MAX_BYTES / 3) + 4096;

export function thumbnailBytes(thumbnail: YoutubeThumbnail): Buffer {
  const bytes = Buffer.from(thumbnail.data, 'base64');
  const signature =
    thumbnail.mime === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff';
  if (
    bytes.length > THUMBNAIL_MAX_BYTES ||
    bytes.toString('base64') !== thumbnail.data ||
    !bytes
      .subarray(0, signature.length / 2)
      .equals(Buffer.from(signature, 'hex'))
  ) {
    throw new YoutubeError(
      '미리보기 이미지로 2MB 이하의 PNG 또는 JPEG 파일을 선택하십시오.',
    );
  }
  return bytes;
}

export function youtubePreferencesFile(file: string) {
  return {
    async read(): Promise<YoutubePreferences> {
      try {
        if ((await stat(file)).size > MAX_FILE_BYTES) {
          throw new YoutubeError(
            'YouTube preferences file exceeds its size limit',
          );
        }
        const parsed = parseYoutubePreferences(
          JSON.parse(await readFile(file, 'utf8')),
        );
        if (!parsed.ok) {
          throw new YoutubeError('Invalid YouTube preferences file');
        }
        if (parsed.value.thumbnail) thumbnailBytes(parsed.value.thumbnail);
        return parsed.value;
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ) {
          return DEFAULT_BROADCAST_DETAILS;
        }
        throw error;
      }
    },
    async write(value: YoutubePreferences): Promise<void> {
      if (value.thumbnail) thumbnailBytes(value.thumbnail);
      const result = await writeFileAtomically(file, JSON.stringify(value));
      if (!result.ok) {
        throw new YoutubeError('방송 설정을 저장하지 못했습니다.');
      }
    },
  };
}
