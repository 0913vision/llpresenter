import {mkdir, readdir, readFile, utimes, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {StudioFailurePictures} from '@main/youtube/studioFailurePicture';
import {makeTempDir} from '../../fixtures/tempDir';

it('saves one JPEG and keeps the five newest Studio pictures', async () => {
  const directory = await makeTempDir();
  for (const index of [4, 0, 1, 5, 3, 2]) {
    const suffix = index % 2 === 0 ? '-000000' : '';
    const file = join(
      directory,
      `studio-test-${String(index)}-verify${suffix}.jpg`,
    );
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

  const failure = {videoId: 'video_1-2', step: 'replay'} as const;
  try {
    for (const [seconds, time] of [
      [3, '010203'],
      [27, '010227'],
    ] as const) {
      vi.setSystemTime(new Date(2026, 11, 15, 1, 2, seconds));
      expect(await pictures.capture({captureScreenshot}, failure, signal)).toBe(
        `studio-video_1-2-replay-${time}.jpg`,
      );
      expect(
        await readFile(join(directory, `studio-video_1-2-replay-${time}.jpg`)),
      ).toEqual(bytes);
    }
  } finally {
    vi.useRealTimers();
  }
  expect(captureScreenshot.mock.calls).toEqual([[signal], [signal]]);
  expect((await readdir(directory)).sort()).toEqual([
    'main.log',
    'studio-folder-replay.jpg',
    'studio-test-3-verify.jpg',
    'studio-test-4-verify-000000.jpg',
    'studio-test-5-verify.jpg',
    'studio-video_1-2-replay-010203.jpg',
    'studio-video_1-2-replay-010227.jpg',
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

it('keeps both tab pictures when the same step fails in the same second', async () => {
  const directory = await makeTempDir();
  const log = {warn: vi.fn()};
  const pictures = new StudioFailurePictures(directory, log);
  const {signal} = new AbortController();
  const dialog = Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]);
  const replay = Buffer.from([0xff, 0xd8, 2, 0xff, 0xd9]);
  vi.setSystemTime(new Date(2026, 11, 15, 1, 2, 3));
  try {
    await expect(
      Promise.all([
        pictures.capture(
          {captureScreenshot: vi.fn().mockResolvedValue(dialog)},
          {
            videoId: 'video',
            tab: 'dialog',
            step: 'load',
          },
          signal,
        ),
        pictures.capture(
          {captureScreenshot: vi.fn().mockResolvedValue(replay)},
          {
            videoId: 'video',
            tab: 'replay',
            step: 'load',
          },
          signal,
        ),
      ]),
    ).resolves.toEqual([
      'studio-video-dialog-load-010203.jpg',
      'studio-video-replay-load-010203.jpg',
    ]);
    expect(
      await readFile(join(directory, 'studio-video-dialog-load-010203.jpg')),
    ).toEqual(dialog);
    expect(
      await readFile(join(directory, 'studio-video-replay-load-010203.jpg')),
    ).toEqual(replay);
    expect(log.warn).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
