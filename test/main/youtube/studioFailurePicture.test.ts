import {mkdir, readdir, readFile, utimes, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {StudioFailurePictures} from '@main/youtube/studioFailurePicture';
import {makeTempDir} from '../../fixtures/tempDir';

it('saves one JPEG and keeps the five newest Studio pictures', async () => {
  const directory = await makeTempDir();
  for (const index of [4, 0, 1, 5, 3, 2]) {
    const file = join(directory, `studio-test-${String(index)}-verify.jpg`);
    await writeFile(file, '');
    await utimes(file, index + 1, index + 1);
  }
  await writeFile(join(directory, 'main.log'), 'keep this log');
  await mkdir(join(directory, 'studio-folder-replay.jpg'));
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const captureScreenshot = vi.fn().mockResolvedValue(bytes);
  const log = {warn: vi.fn()};
  const pictures = new StudioFailurePictures(directory, log);
  const {signal} = new AbortController();

  const name = await pictures.capture(
    {captureScreenshot},
    {videoId: 'video_1-2', step: 'replay'},
    signal,
  );
  expect(name).toBe('studio-video_1-2-replay.jpg');
  expect(captureScreenshot).toHaveBeenCalledExactlyOnceWith(signal);
  expect(
    await readFile(join(directory, 'studio-video_1-2-replay.jpg')),
  ).toEqual(bytes);
  expect((await readdir(directory)).sort()).toEqual([
    'main.log',
    'studio-folder-replay.jpg',
    'studio-test-2-verify.jpg',
    'studio-test-3-verify.jpg',
    'studio-test-4-verify.jpg',
    'studio-test-5-verify.jpg',
    'studio-video_1-2-replay.jpg',
  ]);
  expect(log.warn).not.toHaveBeenCalled();
});

it('reports a capture error once and returns without a picture', async () => {
  const directory = await makeTempDir();
  const captureScreenshot = vi.fn().mockRejectedValue(new Error('No page'));
  const log = {warn: vi.fn()};
  const pictures = new StudioFailurePictures(directory, log);
  expect(
    await pictures.capture(
      {captureScreenshot},
      {videoId: 'video', step: 'replay'},
      new AbortController().signal,
    ),
  ).toBeUndefined();
  expect(captureScreenshot).toHaveBeenCalledOnce();
  expect(log.warn).toHaveBeenCalledExactlyOnceWith(
    'Could not save Studio failure screenshot at step replay',
  );
  expect(await readdir(directory)).toEqual([]);
});
