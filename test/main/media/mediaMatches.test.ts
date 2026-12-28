import {expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import {mediaMatches} from '@main/media/mediaMatches';
import type {FolderFile} from '@main/media/mediaScan';

const first = createMediaId('00000000-0000-4000-8000-000000000001');
const second = createMediaId('00000000-0000-4000-8000-000000000002');

const thirdId = createMediaId('00000000-0000-4000-8000-000000000003');

function file(path: string, parent = 'a', modified = 1): FolderFile {
  return {path, parent, modified, changed: modified, kind: 'video', size: 5};
}

function scan(...files: FolderFile[]) {
  return {folders: [], files: new Map(files.map(row => [row.path, row]))};
}

function entry(path: string, id = first) {
  return {path, item: {id, kind: 'video' as const, size: 5}};
}

const old = file('a/clip.webm');
const moved = file('b/clip.webm', 'b', 2);
const renamed = file('b/other.webm', 'b');

it('uses the folder first, then the name, then the time across folders', () => {
  const sameFolder = file('a/new.webm');
  const other = file('c/next.webm', 'c');
  const third = file('d/last.webm', 'd');
  const {paths} = mediaMatches(
    scan(old, other, third),
    scan(renamed, moved, sameFolder),
    {
      listed: [
        entry(old.path),
        entry(other.path, second),
        entry(third.path, thirdId),
      ],
    },
  );
  expect(paths).toEqual(new Map([[old.path, sameFolder.path]]));
  const next = mediaMatches(scan(old, other), scan(moved, renamed), {
    listed: [entry(old.path), entry(other.path, second)],
  });
  expect(next.paths).toEqual(
    new Map([
      [old.path, moved.path],
      [other.path, renamed.path],
    ]),
  );
});

it('uses the name before the size at startup and counts shared paths once', () => {
  const other = entry('c/next.webm', second);
  const {paths} = mediaMatches(undefined, scan(moved, renamed), {
    listed: [entry(old.path), entry(old.path, thirdId), other],
  });
  expect(paths).toEqual(
    new Map([
      [old.path, moved.path],
      [other.path, renamed.path],
    ]),
  );
});

it('leaves ambiguous pairs on either side alone at startup and while running', () => {
  const other = file('a/next.webm');
  const extra = file('b/extra.webm', 'b');
  for (const previous of [undefined, scan(old, other)]) {
    expect(
      mediaMatches(previous, scan(renamed), {
        listed: [entry(old.path), entry(other.path, second)],
      }).paths.size,
    ).toBe(0);
    expect(
      mediaMatches(previous, scan(renamed, extra), {listed: [entry(old.path)]})
        .paths.size,
    ).toBe(0);
  }
});

it('excludes files already present and paths reserved for app operations', () => {
  const listed = [entry(old.path)];
  expect(mediaMatches(scan(old, moved), scan(moved), {listed}).paths.size).toBe(
    0,
  );
  for (const path of [old.path, moved.path]) {
    expect(
      mediaMatches(scan(old), scan(moved), {listed, blocked: new Set([path])})
        .paths.size,
    ).toBe(0);
  }
});

it('requires a known byte size and the same kind at startup', () => {
  const item = {id: first, kind: 'video' as const};
  for (const missing of [
    item,
    {...item, size: 4},
    {...item, kind: 'image' as const, size: 5},
  ]) {
    expect(
      mediaMatches(undefined, scan(moved), {
        listed: [{path: old.path, item: missing}],
      }).paths.size,
    ).toBe(0);
  }
});

it('returns shared records newest first and excludes a deleted item', () => {
  const retired = {...entry(old.path), retired: true as const};
  const records = [
    retired,
    entry(old.path, thirdId),
    {...retired, item: {...retired.item, id: second}},
  ];
  const previous = scan(moved);
  expect(
    mediaMatches(previous, previous, {removed: records}).returns.size,
  ).toBe(0);
  expect(
    mediaMatches(previous, previous, {
      removed: records,
      settling: new Set([moved.path]),
    }).returns.size,
  ).toBe(2);
  for (const target of [old, moved]) {
    const {returns} = mediaMatches(undefined, scan(target), {removed: records});
    expect([...returns]).toEqual([
      [second, target.path],
      [first, target.path],
    ]);
  }
  expect(
    mediaMatches(undefined, scan(moved), {removed: [entry(old.path)]}).returns
      .size,
  ).toBe(0);
  expect(
    mediaMatches(undefined, scan(moved), {
      removed: [retired, {...entry('c/clip.webm', second), retired: true}],
    }).returns.size,
  ).toBe(0);
  expect(
    mediaMatches(undefined, scan(moved, file('c/clip.webm')), {
      removed: [retired],
    }).returns.size,
  ).toBe(0);
});
