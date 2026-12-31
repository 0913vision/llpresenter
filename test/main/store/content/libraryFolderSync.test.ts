import {mkdir, writeFile, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, onTestFinished, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {installMockClock} from '@fixtures/mockClock';
import {quietLog, songFile} from '@fixtures/main/store/contentStoreFixtures';
import {LibraryFolderSync} from '@main/store/content/libraryFolderSync';

async function setup() {
  const root = await makeTempDir();
  const songs = join(root, 'Songs');
  const scores = join(root, 'Scores');
  const sub = join(songs, 'One', 'Two');
  await mkdir(sub, {recursive: true});
  await mkdir(scores);
  const clock = installMockClock();
  const log = quietLog();
  const apply = vi.fn<
    ConstructorParameters<typeof LibraryFolderSync>[0]['apply']
  >(() => Promise.resolve(true));
  const mockWatchers = new Map<string, (path?: string) => void>();
  const follower = new LibraryFolderSync({
    roots: {songs, scores},
    log,
    apply,
    now: () => clock.now().getTime(),
    watch: (folder, change) => {
      mockWatchers.set(folder, change);
      return () => {
        mockWatchers.delete(folder);
      };
    },
  });
  follower.start();
  onTestFinished(() => follower.dispose());
  await follower.sync();
  apply.mockClear();
  const file = join(sub, 'song.llsong');
  return {clock, log, apply, follower, file, songs, scores, mockWatchers};
}

it('waits for a stable nested file, then follows its changes and removal', async () => {
  const {clock, apply, follower, file, songs, mockWatchers} = await setup();
  expect(mockWatchers.size).toBe(2);
  const {data} = songFile();
  await writeFile(file, '{');
  mockWatchers.get(songs)?.('One/Two/song.llsong');
  await follower.sync();
  await writeFile(file, JSON.stringify(data));
  await clock.advance(1000);
  await follower.sync();
  expect(apply.mock.calls.at(-1)?.[0].get(file)).toBeNull();
  await clock.advance(1000);
  await follower.sync();
  expect(apply).toHaveBeenLastCalledWith(
    new Map([[file, expect.objectContaining({data})]]),
    ['One'],
    {settling: false, revision: undefined},
  );
  await writeFile(file, JSON.stringify({...data, title: 'Changed'}));
  await follower.sync();
  await clock.advance(1000);
  await follower.sync();
  expect(apply.mock.calls.at(-1)?.[0].get(file)?.data.title).toBe('Changed');
  await unlink(file);
  await follower.sync();
  expect(apply).toHaveBeenLastCalledWith(new Map(), ['One'], {
    settling: false,
    revision: undefined,
  });
});

it('logs broken JSON, wrong schema and a misplaced score once per file', async () => {
  const {clock, log, follower, file, scores} = await setup();
  await writeFile(file, '{');
  await writeFile(join(scores, 'invalid.llsong'), '{}');
  await writeFile(
    join(scores, 'wrong.llsong'),
    JSON.stringify(songFile().data),
  );
  await follower.sync();
  await clock.advance(1000);
  await follower.sync();
  await follower.sync();
  expect(log.warn).toHaveBeenCalledTimes(3);
  expect(log.warn).toHaveBeenCalledWith(
    'Ignored library file',
    expect.objectContaining({file}),
  );
});
