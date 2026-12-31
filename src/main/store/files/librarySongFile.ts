import {parseSong, type Song} from '@core/schema/songs/song';
import type {ParseFile} from './readFiles';

/** Checks the folder marker as well as the file's schema. */
export function parseLibrarySong(
  text: string,
  file: string,
  score: boolean,
): ReturnType<ParseFile<Song>> {
  const parsed = parseSong(text, file);
  if (!parsed.ok || Boolean(parsed.value.data.score) === score) return parsed;
  return {
    ok: false,
    error: {
      kind: 'invalid',
      reasonKind: 'invalid-content',
      file,
      field: 'score',
      message: 'The score marker does not match the library folder',
    },
  };
}
