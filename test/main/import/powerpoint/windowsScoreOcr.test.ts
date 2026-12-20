import {expect, it, vi} from 'vitest';
import type {ExecFileOptionsWithStringEncoding} from 'node:child_process';
import {makeTempDir} from '@fixtures/tempDir';
import {
  bandLyric,
  koreanLyric,
  readWindowsScoreOcr,
} from '@main/import/powerpoint/windowsScoreOcr';

it('keeps Hangul and spaces, dropping noisy lines and joining fragments', () => {
  expect(koreanLyric('1 가 나 - 다 라')).toBe('가 나 다 라');
  expect(koreanLyric('abc123가')).toBe('');
  expect(bandLyric(['가 나', 'noise', '다 라'])).toBe('가 나 다 라');
});
it('reports unavailable on non-Windows', async () => {
  await expect(
    readWindowsScoreOcr(
      {folder: 'unused', paths: []},
      new AbortController().signal,
      {
        platform: 'linux',
        root: undefined,
      },
    ),
  ).resolves.toEqual({available: false, bands: []});
});

type Exec = (
  ...args: [
    program: string,
    args: readonly string[],
    options: ExecFileOptionsWithStringEncoding,
    done: (error: Error | null, stdout: string, stderr: string) => void,
  ]
) => void;
const native = vi.hoisted(() => ({exec: vi.fn<Exec>()}));
vi.mock('node:child_process', () => ({execFile: native.exec}));

it('runs a hidden process with the import signal and aborts it on cancel', async () => {
  const controller = new AbortController();
  native.exec.mockImplementation((...args) => {
    const [, , options, done] = args;
    options.signal?.addEventListener(
      'abort',
      () => done(new Error('aborted'), '', ''),
      {once: true},
    );
  });
  const promise = readWindowsScoreOcr(
    {folder: await makeTempDir(), paths: []},
    controller.signal,
    {platform: 'win32', root: 'C:\\Windows'},
  );
  const rejected = expect(promise).rejects.toThrow('PowerShell failed');
  await vi.waitFor(() => expect(native.exec).toHaveBeenCalledOnce());
  expect(native.exec.mock.calls[0]?.[2]).toMatchObject({
    windowsHide: true,
    signal: controller.signal,
  });
  controller.abort();
  await rejected;
});
