import {expect, it, vi} from 'vitest';
import {join} from 'node:path';
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {makeTempDir} from '@fixtures/tempDir';
import {commitFiles} from '@main/import/bundle/transaction';

it('restores the original list and removes new files when a later target is occupied', async () => {
  const root = await makeTempDir();
  const list = join(root, 'media.json');
  const occupied = join(root, 'existing');
  await writeFile(list, 'original');
  await writeFile(occupied, 'existing');
  const publish = vi.fn();
  await expect(
    commitFiles(
      [
        {file: join(root, 'new', 'picture'), data: 'picture'},
        {file: list, data: 'changed', replace: true},
        {file: occupied, data: 'replacement'},
      ],
      () => undefined,
      publish,
    ),
  ).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(await readFile(list, 'utf8')).toBe('original');
  expect(await readFile(occupied, 'utf8')).toBe('existing');
  expect((await readdir(root)).sort()).toEqual(['existing', 'media.json']);
});
