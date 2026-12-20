import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {songIdSchema} from '@core/schema/common/ids';
import {parseSong, SONG_SCHEMA_VERSION} from '@core/schema/songs/song';
import {testId} from '@fixtures/core/schema/testHelpers';
import {lyricsSlide} from '@fixtures/core/slides';
import {
  SONG,
  locations,
  setUp,
  songEdit,
  songFile,
  stored,
} from '@fixtures/main/store/contentStoreFixtures';
import {HYMN_ONE_ID, hymnOne} from '@fixtures/main/store/testFiles';

const OTHER_ID = '7a2d3b0f-5c8e-4d2b-8f30-1234567890bc';
const OTHER = testId(songIdSchema, OTHER_ID);
const OTHER_TITLE = '주 하나님 지으신 모든 세계';

/** The fixture song and a second song titled {@link OTHER_TITLE}. */
function twoSongs() {
  const other = stored(
    parseSong,
    {...hymnOne(), id: OTHER_ID, title: OTHER_TITLE},
    join(locations.songs, 'other.llsong'),
  );
  return setUp([], {
    songs: new Map([
      [HYMN_ONE_ID, songFile()],
      [OTHER_ID, other],
    ]),
  });
}

/** The same title written with decomposed Hangul and spaces around it. */
const otherTitleAsTyped = ` ${OTHER_TITLE.normalize('NFD')}  `;

const verses = [lyricsSlide(1, ['찬양 첫 줄'], {label: '1절'})];

describe('song titles', () => {
  it.each([
    {name: 'a blank title', title: '   ', reason: 'invalid'},
    {name: 'a title too long', title: '가'.repeat(201), reason: 'invalid'},
    {
      name: 'the title of another song',
      title: otherTitleAsTyped,
      reason: 'duplicate-title',
    },
  ])(
    'refuses an update to $name and keeps the song',
    async ({title, reason}) => {
      const {store, files} = twoSongs();

      const result = await store.apply(songEdit(store, title, 1));

      expect(result).toMatchObject({ok: false, error: {reason}});
      expect(store.song(SONG)?.song.title).toBe('만복의 근원 하나님');
      await store.flush();
      expect(files.written).toEqual([]);
    },
  );

  it.each([
    {name: 'a blank title', title: '   ', reason: 'invalid'},
    {name: 'a title too long', title: '가'.repeat(201), reason: 'invalid'},
    {
      name: 'the title of another song',
      title: otherTitleAsTyped,
      reason: 'duplicate-title',
    },
    {
      name: 'the title of the song it copies',
      title: '만복의 근원 하나님',
      reason: 'duplicate-title',
    },
  ])('refuses to save a copy under $name', async ({title, reason}) => {
    const {store, files} = twoSongs();
    const song = store.song(SONG)?.song;
    if (song === undefined) throw new Error('Missing fixture song');

    const result = await store.apply({
      type: 'song.saveAs',
      song: {...song, title},
    });

    expect(result).toMatchObject({ok: false, error: {reason}});
    expect(store.songList().map(({id}) => id)).toEqual(
      expect.arrayContaining([SONG, OTHER]),
    );
    expect(store.songList()).toHaveLength(2);
    expect(files.written).toEqual([]);
  });

  it.each([
    {name: 'a new song', target: {kind: 'new'} as const},
    {
      name: 'an overwrite',
      target: {kind: 'overwrite', songId: SONG, baseRevision: 1} as const,
    },
  ])(
    'refuses an import as $name under the title of another song',
    async ({target}) => {
      const {store, files} = twoSongs();

      const result = await store.apply({
        type: 'song.import',
        draft: {title: otherTitleAsTyped, slides: verses},
        target,
      });

      expect(result).toMatchObject({
        ok: false,
        error: {reason: 'duplicate-title'},
      });
      expect(store.songList()).toHaveLength(2);
      expect(store.song(SONG)?.song.title).toBe('만복의 근원 하나님');
      expect(files.written).toEqual([]);
    },
  );

  it('refuses an import under a title too long, and takes one at the limit', async () => {
    const {store} = twoSongs();
    const imported = (title: string) =>
      store.apply({
        type: 'song.import',
        draft: {title, slides: verses},
        target: {kind: 'new'},
      });

    expect(await imported('가'.repeat(201))).toMatchObject({
      ok: false,
      error: {reason: 'invalid'},
    });
    expect(await imported('가'.repeat(200))).toMatchObject({ok: true});
  });

  it('lets an import overwrite a song under its own title', async () => {
    const {store} = twoSongs();

    const result = await store.apply({
      type: 'song.import',
      draft: {title: OTHER_TITLE, slides: verses},
      target: {kind: 'overwrite', songId: OTHER, baseRevision: 1},
    });

    expect(result).toMatchObject({ok: true, value: {id: OTHER}});
    expect(store.song(OTHER)?.song.slides).toEqual(verses);
  });
});

describe('song edits the file refuses', () => {
  it('refuses an import over a song that changed since the import began', async () => {
    const {store} = twoSongs();
    await store.apply(songEdit(store, '만복의 근원', 1));

    const result = await store.apply({
      type: 'song.import',
      draft: {title: '새 찬양', slides: verses},
      target: {kind: 'overwrite', songId: SONG, baseRevision: 1},
    });

    expect(result).toMatchObject({ok: false, error: {reason: 'stale'}});
    expect(store.song(SONG)?.song.title).toBe('만복의 근원');
  });

  it('refuses an import, a copy and an update with no slide at all', async () => {
    const {store, files} = twoSongs();
    const song = store.song(SONG)?.song;
    if (song === undefined) throw new Error('Missing fixture song');
    const {titleSlide: _titleSlide, ...withoutTitle} = song;
    const empty = {...withoutTitle, slides: []};

    const results = [
      await store.apply({
        type: 'song.import',
        draft: {title: '새 찬양', slides: []},
        target: {kind: 'new'},
      }),
      await store.apply({
        type: 'song.saveAs',
        song: {...empty, title: '새 찬양'},
      }),
      await store.apply({type: 'song.update', song: empty, baseRevision: 1}),
    ];

    expect(
      results.map(result => (result.ok ? 'saved' : result.error.reason)),
    ).toEqual(['invalid', 'invalid', 'invalid']);
    expect(store.song(SONG)?.song.slides).toEqual(song.slides);
    expect(store.songList()).toHaveLength(2);
    expect(files.written).toEqual([]);
  });

  it('refuses to delete a song a newer app version wrote, and keeps its file', async () => {
    const newer = songFile({
      ...hymnOne(),
      schemaVersion: SONG_SCHEMA_VERSION + 1,
    });
    const {store, files} = setUp([], {songs: new Map([[HYMN_ONE_ID, newer]])});

    const result = await store.apply({type: 'song.delete', songId: SONG});

    expect(result).toMatchObject({ok: false, error: {reason: 'read-only'}});
    expect(store.song(SONG)).not.toBeNull();
    expect(files.removed).toEqual([]);
  });
});

it('imports a score alongside a song of the same title, refusing cross-kind overwrite', async () => {
  const {store, files} = twoSongs();
  const draft = {title: OTHER_TITLE, score: true as const, slides: verses};
  const result = await store.apply({
    type: 'song.import',
    draft,
    target: {kind: 'new'},
  });
  expect(result.ok).toBe(true);
  expect(store.songList().filter(row => row.score)).toMatchObject([
    {title: OTHER_TITLE, score: true},
  ]);
  expect(store.songList().filter(row => !row.score)).toHaveLength(2);
  expect(files.written).toHaveLength(1);
  expect(files.written[0]).toContain(locations.scores);
  expect(
    await store.apply({
      type: 'song.import',
      draft,
      target: {kind: 'overwrite', songId: OTHER, baseRevision: 1},
    }),
  ).toMatchObject({ok: false, error: {reason: 'invalid'}});
});
