import {readFile, stat} from 'node:fs/promises';
import {
  parseSavedYoutubeBroadcast,
  type SavedYoutubeBroadcast,
} from '@core/schema/youtube/youtubeIpc';
import {
  parseSettingsEdit,
  type SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import type {EditResult} from '@core/schema/services/contentEdit';
import {writeFileAtomically} from '../base/files/atomicWrite';
import {YoutubeError} from './failure';

/** The durable preferences and active broadcast needed after restart. */
export interface YoutubePersistence {
  readStream(): Promise<{id: string; name?: string | undefined}>;
  writeStream(id: string, name?: string): Promise<void>;
  readBroadcast(): Promise<SavedYoutubeBroadcast | null>;
  writeBroadcast(value: SavedYoutubeBroadcast | null): Promise<void>;
}

/** Connects YouTube state to the settings store and an atomic user-data file. */
export function youtubePersistence(
  file: string,
  settings: Promise<SettingsReader | null>,
  apply: (edit: SettingsEdit) => Promise<EditResult>,
): YoutubePersistence {
  return {
    async readStream() {
      const store = await settings;
      if (!store) throw new YoutubeError('환경설정을 불러오지 못했습니다.');
      const {youtubeStreamId, youtubeStreamName} = store.preferences();
      return {id: youtubeStreamId, name: youtubeStreamName};
    },
    async writeStream(id, name) {
      const store = await settings;
      if (!store) throw new YoutubeError('환경설정을 저장하지 못했습니다.');
      const document = store.get('preferences');
      if (document.name !== 'preferences' || document.access !== 'editable') {
        throw new YoutubeError('환경설정을 저장하지 못했습니다.');
      }
      const value = {...document.value, youtubeStreamId: id};
      if (name) value.youtubeStreamName = name;
      else delete value.youtubeStreamName;
      const edit = parseSettingsEdit({
        type: 'settings.update',
        name: 'preferences',
        baseRevision: document.revision,
        value,
      });
      if (!edit.ok || !(await apply(edit.value)).ok) {
        throw new YoutubeError('스트림 선택을 저장하지 못했습니다.');
      }
    },
    async readBroadcast() {
      try {
        if ((await stat(file)).size > 4096) {
          throw new YoutubeError('Broadcast state too large');
        }
        const input: unknown = JSON.parse(await readFile(file, 'utf8'));
        if (input === null) return null;
        const parsed = parseSavedYoutubeBroadcast(input);
        if (!parsed.ok) throw new YoutubeError('Invalid broadcast state');
        return parsed.value;
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ) {
          return null;
        }
        throw error;
      }
    },
    async writeBroadcast(value) {
      const result = await writeFileAtomically(file, JSON.stringify(value));
      if (!result.ok) {
        throw new YoutubeError('방송 상태를 저장하지 못했습니다.');
      }
    },
  };
}
