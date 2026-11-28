import {describe, expect, it} from 'vitest';
import {
  createAudioPlaylistId,
  createMediaId,
  createMediaPlaylistId,
} from '@core/schema/common/ids';
import {parseMediaDocument} from '@core/schema/media/mediaEdit';
import type {MediaList} from '@core/schema/media/mediaList';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {
  captureMediaDeletion,
  deletionEdit,
  redoMediaDeletion,
  undoMediaDeletion,
  type MediaDeletion,
} from '@main/store/media/mediaDeletionHistory';
import {editMediaList, type MediaListEdit} from '@main/store/media/mediaEdits';

function uuid(index: number) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}
const A = createMediaId(uuid(1));
const B = createMediaId(uuid(2));
const C = createMediaId(uuid(3));
const SONG = createMediaId(uuid(4));
const HYMN = createMediaId(uuid(5));
const TWICE = createMediaPlaylistId(uuid(11));
const BETWEEN = createMediaPlaylistId(uuid(12));
const EMPTY = createMediaPlaylistId(uuid(13));
const SOUNDS = createAudioPlaylistId(uuid(21));
const ONE_SOUND = createAudioPlaylistId(uuid(22));

/**
 * Items that sit in several playlists, twice in one and between repeats of
 * another item in the next, so a restore has to find the right neighbour.
 */
const list = expectSuccess(
  parseMediaDocument({
    name: 'media',
    access: 'editable',
    revision: 1,
    value: {
      format: 'llmedia',
      schemaVersion: 1,
      items: [
        {id: A, name: '빛', kind: 'image', file: 'a.png', size: 1},
        {id: B, name: '물결', kind: 'video', file: 'b.mp4', size: 1},
        {id: C, name: '숲', kind: 'image', file: 'c.png', size: 1},
        {id: SONG, name: '반주', kind: 'audio', file: 'd.mp3', size: 1},
        {id: HYMN, name: '찬송', kind: 'audio', file: 'e.mp3', size: 1},
      ],
      playlists: [
        {id: TWICE, name: '두 번', items: [A, B, A, C]},
        {id: BETWEEN, name: '사이', items: [B, A, B, A, A]},
        {id: EMPTY, name: '빈 목록', items: []},
      ],
      audioPlaylists: [
        {id: SOUNDS, name: '소리', items: [SONG, HYMN, SONG], loop: true},
        {id: ONE_SOUND, name: '하나', items: [HYMN], loop: false},
      ],
    },
  }),
).value;

type DeleteEdit = Extract<
  MediaListEdit,
  {type: 'media.delete' | 'media.playlist.delete'}
>;

/** Deletes with the real edit and returns the list after it and the record. */
function deleted(value: MediaList, edit: DeleteEdit) {
  const step = captureMediaDeletion(value, edit);
  if (step === undefined) throw new Error('nothing to delete');
  return {step, after: expectSuccess(editMediaList(value, edit)).value};
}

function itemEdit(mediaId: typeof A): DeleteEdit {
  return {type: 'media.delete', mediaId};
}

function mediaPlaylistEdit(id: typeof TWICE): DeleteEdit {
  return {type: 'media.playlist.delete', playlist: {kind: 'media', id}};
}

function audioPlaylistEdit(id: typeof SOUNDS): DeleteEdit {
  return {type: 'media.playlist.delete', playlist: {kind: 'audio', id}};
}

const everyDeletion: ReadonlyArray<{name: string; edit: DeleteEdit}> = [
  {name: 'picture that is twice in one playlist', edit: itemEdit(A)},
  {name: 'video between repeats of a picture', edit: itemEdit(B)},
  {name: 'picture at the end of a playlist', edit: itemEdit(C)},
  {name: 'sound that is twice in a looping playlist', edit: itemEdit(SONG)},
  {name: 'last item, alone in one playlist', edit: itemEdit(HYMN)},
  {name: 'first media playlist', edit: mediaPlaylistEdit(TWICE)},
  {name: 'middle media playlist', edit: mediaPlaylistEdit(BETWEEN)},
  {name: 'empty last media playlist', edit: mediaPlaylistEdit(EMPTY)},
  {name: 'looping audio playlist', edit: audioPlaylistEdit(SOUNDS)},
  {name: 'last audio playlist', edit: audioPlaylistEdit(ONE_SOUND)},
];

describe('undoMediaDeletion', () => {
  it.each(everyDeletion)(
    'puts the $name back exactly where it was',
    ({edit}) => {
      const {step, after} = deleted(list, edit);

      const restored = expectSuccess(undoMediaDeletion(after, step));

      expect(restored.value).toEqual(list);
    },
  );

  it('puts an item back before the item that followed it, after that one moved', () => {
    const {step, after} = deleted(list, itemEdit(B));
    const moved: MediaList = {
      ...after,
      items: [
        ...after.items.filter(item => item.id === C),
        ...after.items.filter(item => item.id !== C),
      ],
    };

    const restored = expectSuccess(undoMediaDeletion(moved, step)).value;

    expect(restored.items.map(item => item.id)).toEqual([B, C, A, SONG, HYMN]);
  });

  it('falls back to the old place, within the list, when the following item is gone too', () => {
    const {step: last, after} = deleted(list, itemEdit(HYMN));
    const {after: shorter} = deleted(after, itemEdit(A));

    const restored = expectSuccess(undoMediaDeletion(shorter, last)).value;

    expect(restored.items.map(item => item.id)).toEqual([B, C, SONG, HYMN]);
    expect(
      restored.audioPlaylists.find(row => row.id === ONE_SOUND)?.items,
    ).toEqual([HYMN]);
  });

  it('puts a playlist back before the one that followed it', () => {
    const {step, after} = deleted(list, mediaPlaylistEdit(TWICE));
    const reordered: MediaList = {
      ...after,
      playlists: [...after.playlists].reverse(),
    };

    const restored = expectSuccess(undoMediaDeletion(reordered, step)).value;

    expect(restored.playlists.map(row => row.id)).toEqual([
      EMPTY,
      TWICE,
      BETWEEN,
    ]);
  });

  it.each([
    {name: 'an item', edit: itemEdit(A), message: 'Media already exists'},
    {
      name: 'a media playlist',
      edit: mediaPlaylistEdit(BETWEEN),
      message: 'Playlist already exists',
    },
    {
      name: 'an audio playlist',
      edit: audioPlaylistEdit(SOUNDS),
      message: 'Playlist already exists',
    },
  ])('refuses $name that is back already as stale', ({edit, message}) => {
    const step = captureMediaDeletion(list, edit);
    if (step === undefined) throw new Error('nothing to delete');

    expect(undoMediaDeletion(list, step)).toEqual({
      ok: false,
      error: {reason: 'stale', message},
    });
  });
});

describe('redoMediaDeletion', () => {
  it.each(everyDeletion)('deletes the restored $name again', ({edit}) => {
    const {step, after} = deleted(list, edit);
    const restored = expectSuccess(undoMediaDeletion(after, step)).value;

    expect(expectSuccess(redoMediaDeletion(restored, step)).value).toEqual(
      after,
    );
  });

  it.each([
    {
      name: 'an item renamed since the undo',
      edit: itemEdit(C),
      change: (value: MediaList): MediaList => ({
        ...value,
        items: value.items.map(item =>
          item.id === C ? {...item, name: '새 숲'} : item,
        ),
      }),
      message: 'Restored media changed',
    },
    {
      name: 'a media playlist changed since the undo',
      edit: mediaPlaylistEdit(TWICE),
      change: (value: MediaList): MediaList => ({
        ...value,
        playlists: value.playlists.map(row =>
          row.id === TWICE ? {...row, items: [C]} : row,
        ),
      }),
      message: 'Restored playlist changed',
    },
    {
      name: 'an audio playlist deleted again since the undo',
      edit: audioPlaylistEdit(ONE_SOUND),
      change: (value: MediaList): MediaList => ({
        ...value,
        audioPlaylists: value.audioPlaylists.filter(
          row => row.id !== ONE_SOUND,
        ),
      }),
      message: 'Restored playlist changed',
    },
  ])('refuses $name as stale', ({edit, change, message}) => {
    const {step, after} = deleted(list, edit);
    const restored = expectSuccess(undoMediaDeletion(after, step)).value;

    expect(redoMediaDeletion(change(restored), step)).toEqual({
      ok: false,
      error: {reason: 'stale', message},
    });
  });
});

describe('captureMediaDeletion', () => {
  it.each([
    {name: 'an item', edit: itemEdit(createMediaId(uuid(9)))},
    {
      name: 'a media playlist',
      edit: mediaPlaylistEdit(createMediaPlaylistId(uuid(19))),
    },
    {
      name: 'an audio playlist',
      edit: audioPlaylistEdit(createAudioPlaylistId(uuid(29))),
    },
  ])('records nothing for $name that is not in the list', ({edit}) => {
    expect(captureMediaDeletion(list, edit)).toBeUndefined();
  });

  it.each(everyDeletion)(
    'records the $name under the edit that deletes it',
    ({edit}) => {
      const step: MediaDeletion | undefined = captureMediaDeletion(list, edit);
      if (step === undefined) throw new Error('nothing to delete');

      expect(deletionEdit(step)).toEqual(edit);
    },
  );
});
