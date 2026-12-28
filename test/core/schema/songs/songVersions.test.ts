import {expect, it} from 'vitest';
import {
  parseSongVersionReply,
  parseSongVersionRequest,
} from '@core/schema/songs/songVersions';
import {createSongId} from '@core/schema/common/ids';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {lyricsSlide} from '@fixtures/core/slides';

const songId = createSongId('00000000-0000-4000-8000-000000000001');
const key = '2026-12-27_140500';
const list = {kind: 'list' as const, songId};
const read = {kind: 'read' as const, songId, key};
it('accepts only scoped list and read requests with a backup key', () => {
  expect(parseSongVersionRequest(list).ok).toBe(true);
  expect(parseSongVersionRequest(read).ok).toBe(true);
  expect(parseSongVersionRequest({...read, key: '../song'}).ok).toBe(false);
  expect(parseSongVersionRequest({...read, kind: 'copy'}).ok).toBe(false);
});
it('bounds the list and slide counts and checks the requested song and reply kind', () => {
  const row = {key, time: 0, backup: true, count: 1};
  const reply = {kind: 'list', versions: [row]};
  expect(parseSongVersionReply(reply, list).ok).toBe(true);
  expect(parseSongVersionReply(reply, read).ok).toBe(false);
  expect(
    parseSongVersionReply({...reply, versions: Array(201).fill(row)}, list).ok,
  ).toBe(false);
  expect(
    parseSongVersionReply(
      {...reply, versions: [{...row, count: SLIDE_LIMITS.slides + 2}]},
      list,
    ).ok,
  ).toBe(false);
  const song = {
    format: 'llsong',
    schemaVersion: 2,
    title: 'Earlier',
    id: songId,
    slides: [lyricsSlide(1, 'Invented words')],
  };
  expect(parseSongVersionReply({kind: 'read', song}, read).ok).toBe(true);
  expect(
    parseSongVersionReply(
      {kind: 'read', song: {...song, schemaVersion: 3}},
      read,
    ).ok,
  ).toBe(false);
  expect(
    parseSongVersionReply(
      {
        kind: 'read',
        song: {...song, id: '00000000-0000-4000-8000-000000000002'},
      },
      read,
    ).ok,
  ).toBe(false);
});
