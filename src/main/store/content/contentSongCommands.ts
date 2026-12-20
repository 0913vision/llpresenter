import {join} from 'node:path';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import {checkPart} from '@core/schema/common/fileFormat';
import {preserveUnknownFields} from '@core/schema/common/preserveUnknown';
import {createSongId, type SongId} from '@core/schema/common/ids';
import {
  songSchema,
  SONG_SCHEMA_VERSION,
  type Song,
  songPartsOf,
  songSlidesOf,
  withSongSlides,
} from '@core/schema/songs/song';
import {freeName} from '@core/common/freeName';
import {newSongSlides} from '@core/slides';
import type {ContentCommandContext, ContentHandlers} from './contentCommands';
import {slideMakingOf} from './slideMaking';
import {SONG_EXTENSION} from '../files/songFolders';
import {
  normalizeSongTitle,
  SONG_TITLE_LIMIT,
  songTitleFault,
} from '@core/songs';

const NEW_SONG_TITLE = '새 곡';

type SongContentCommandsHandlers = Pick<
  ContentHandlers,
  Extract<ContentEdit['type'], `song.${string}`>
>;

class SongContentCommands {
  constructor(private readonly context: ContentCommandContext) {}

  readonly handlers: SongContentCommandsHandlers = {
    'song.import': edit => this.importSong(edit),
    'song.create': () => this.createSong(),
    'song.saveAs': edit => this.saveSongAs(edit.song),
    'song.update': edit => this.updateSong(edit.song, edit.baseRevision),
    'song.delete': edit => this.deleteSong(edit.songId),
  };

  private async importSong({
    draft,
    target,
  }: Extract<ContentEdit, {type: 'song.import'}>): Promise<EditResult> {
    await this.context.flushAutosave();
    const current =
      target.kind === 'overwrite'
        ? this.context.songs.get(target.songId)
        : undefined;
    if (target.kind === 'overwrite') {
      const checked = this.context.checkEditable(current);
      if (!checked.ok) return checked.error;
      if (checked.value.data.score !== draft.score) {
        return this.context.refuse('invalid', 'The library item kind differs');
      }
      if (checked.value.revision !== target.baseRevision) {
        return this.context.refuse('stale', 'The song changed before import');
      }
    }
    const id = current?.data.id ?? createSongId(this.context.newId());
    const title = normalizeSongTitle(draft.title);
    const refused = this.titleRefusal(title, id, draft.score);
    if (refused !== null) return refused;
    const checked = checkPart(
      songSchema,
      preserveUnknownFields(songSchema, current?.data, {
        format: 'llsong',
        schemaVersion: SONG_SCHEMA_VERSION,
        id,
        title,
        ...(draft.score
          ? {
              score: true,
              slides: draft.slides,
              ...(draft.hymn === undefined ? {} : {hymn: draft.hymn}),
            }
          : songPartsOf(draft.slides, title)),
        updatedAt: this.context.now(),
      }),
    );
    if (!checked.ok) {
      return this.context.refuse('invalid', checked.error.message);
    }
    const file =
      current?.file ??
      join(
        draft.score
          ? this.context.locations.scores
          : this.context.locations.songs,
        `${id}${SONG_EXTENSION}`,
      );
    const full = this.context.savesFull([file]);
    if (full !== null) return full;
    const stored =
      current === undefined
        ? this.context.songs.add(checked.value, file)
        : this.context.songs.replace(current, checked.value);
    this.context.announceSong(id);
    return this.context.answer({id, revision: stored.revision}, [
      await this.context.write(this.context.kinds.song, stored),
    ]);
  }

  private async createSong(): Promise<EditResult> {
    const id = createSongId(this.context.newId());
    const titles = new Set(
      this.context.songs
        .all()
        .filter(({data}) => !data.score)
        .map(({data}) => normalizeSongTitle(data.title)),
    );
    // NOTE(0913vision): docs/spec/05-prep.md, "New song".
    const title = freeName(NEW_SONG_TITLE, titles);
    const song: Song = {
      format: 'llsong',
      schemaVersion: SONG_SCHEMA_VERSION,
      id,
      title,
      ...songPartsOf(
        newSongSlides(slideMakingOf(this.context.settings), title),
        title,
      ),
    };
    const file = join(this.context.locations.songs, `${id}${SONG_EXTENSION}`);
    const full = this.context.savesFull([file]);
    if (full !== null) return full;
    const stored = this.context.songs.add(song, file);
    const written = await this.context.write(this.context.kinds.song, stored);
    this.context.announceSong(id);
    return this.context.answer({id, revision: stored.revision}, [written]);
  }

  private async saveSongAs(input: Song): Promise<EditResult> {
    const title = normalizeSongTitle(input.title);
    const refused = this.titleRefusal(title, '', input.score);
    if (refused !== null) return refused;
    const id = createSongId(this.context.newId());
    const checked = checkPart(songSchema, {
      ...withSongSlides(input, songSlidesOf(input)),
      id,
      title,
      updatedAt: this.context.now(),
    });
    if (!checked.ok) {
      return this.context.refuse('invalid', checked.error.message);
    }
    const file = join(
      input.score
        ? this.context.locations.scores
        : this.context.locations.songs,
      `${id}${SONG_EXTENSION}`,
    );
    const full = this.context.savesFull([file]);
    if (full !== null) return full;
    const stored = this.context.songs.add(checked.value, file);
    const written = await this.context.write(this.context.kinds.song, stored);
    this.context.announceSong(id);
    return this.context.answer({id, revision: stored.revision}, [written]);
  }

  private updateSong(input: Song, baseRevision: number): EditResult {
    const checked = this.context.checkUpdate(
      this.context.songs.get(input.id),
      baseRevision,
      input,
    );
    if (!checked.ok) {
      return checked.error;
    }
    if (input.score !== checked.value.data.score) {
      return this.context.refuse('invalid', 'The library item kind differs');
    }
    const title = normalizeSongTitle(input.title);
    const refused = this.titleRefusal(title, input.id, input.score);
    if (refused !== null) return refused;
    const validated = checkPart(
      songSchema,
      preserveUnknownFields(
        songSchema,
        checked.value.data,
        withSongSlides(input, songSlidesOf(input)),
      ),
    );
    if (!validated.ok) {
      return this.context.refuse('invalid', validated.error.message);
    }
    const song = validated.value;
    const full = this.context.savesFull([checked.value.file]);
    if (full !== null) return full;
    const {
      updatedAt: _updatedAt,
      titleSlide: _titleSlide,
      ...kept
    } = checked.value.data;
    const stored = this.context.songs.replace(checked.value, {
      ...kept,
      ...song,
      title,
    });
    this.context.saveLater(
      this.context.kinds.song,
      this.context.songs,
      song.id,
    );
    this.context.events.songChanged({
      songId: song.id,
      document: this.context.song(song.id),
    });
    if (
      checked.value.data.title !== title ||
      songSlidesOf(checked.value.data).length !== songSlidesOf(song).length
    ) {
      this.context.announceList(
        'songs',
        this.context.songList(),
        this.context.events.songsListChanged,
      );
    }
    return {ok: true, value: {id: song.id, revision: stored.revision}};
  }

  private async deleteSong(songId: SongId): Promise<EditResult> {
    const checked = this.context.checkEditable(this.context.songs.get(songId));
    if (!checked.ok) {
      return checked.error;
    }
    const full = this.context.savesFull([checked.value.file]);
    if (full !== null) return full;
    this.context.songs.remove(songId);
    const written = await this.context.remove(
      this.context.kinds.song,
      checked.value,
    );
    this.context.announceSong(songId);
    return this.context.answer({id: songId, revision: null}, [written]);
  }

  /**
   * The refusal of `title` for song `songId` by the one song title rule, or
   * null when the song may have it.
   */
  private titleRefusal(
    title: string,
    songId: string,
    score?: true,
  ): EditResult | null {
    const songs = this.context.songs
      .all()
      .map(({data}) => data)
      .filter(song => song.score === score);
    switch (songTitleFault(title, songId, songs)) {
      case 'blank':
        return this.context.refuse(
          'invalid',
          'The song title must not be blank',
        );
      case 'long':
        return this.context.refuse(
          'invalid',
          `The song title must have at most ${SONG_TITLE_LIMIT} characters`,
        );
      case 'taken':
        return this.context.refuse(
          'duplicate-title',
          `Another song is titled ${title}`,
        );
      case undefined:
        return null;
    }
  }
}

/**
 * Builds song handlers over live store ports. The facade owns serialization and
 * exception reporting; these handlers do not create a second write queue.
 */
export function createSongContentCommands(
  context: ContentCommandContext,
): SongContentCommandsHandlers {
  return new SongContentCommands(context).handlers;
}
