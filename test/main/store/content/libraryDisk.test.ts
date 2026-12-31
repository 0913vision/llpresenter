import {writeFile, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {it, expect, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {songFile} from '@fixtures/main/store/contentStoreFixtures';
import {LibraryDisk} from '@main/store/content/libraryDisk';

it('distinguishes a completed save from an outside edit or removal before autosave', async () => {
  const file = join(await makeTempDir(), 'song.llsong');
  const {data} = songFile();
  const conflict = vi.fn();
  const disk = new LibraryDisk(
    new Map([[data.id, {...songFile(), file}]]),
    conflict,
  );
  disk.start();
  const target = {file, id: data.id, kind: 'song' as const};
  const text = JSON.stringify({...data, title: 'Saved'});
  const request = {target, text: JSON.stringify({...data, title: 'Draft'})};
  await writeFile(file, text);
  disk.saved({target, text});
  expect(await disk.check(request)).toBeUndefined();
  expect(conflict).not.toHaveBeenCalled();
  await writeFile(file, JSON.stringify({...data, title: 'Outside'}));
  expect(await disk.check(request)).toBeUndefined();
  expect(conflict).toHaveBeenCalledWith(data.id);
  await unlink(file);
  await disk.check(request);
  expect(conflict).toHaveBeenCalledTimes(2);
  await writeFile(file, '{');
  expect(await disk.check(request)).toMatchObject({ok: false});
});
