import type {ExecFileOptionsWithStringEncoding} from 'node:child_process';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {retryStudioLaunch, StudioBrowser} from '@main/youtube/studioBrowser';

it('relaunches Studio once and returns the second result', async () => {
  const launch = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error('first launch failed'))
    .mockResolvedValueOnce('applied');
  const relaunching = vi.fn();
  await expect(
    retryStudioLaunch(launch, {
      signal: new AbortController().signal,
      relaunching,
      waitMs: 0,
    }),
  ).resolves.toBe('applied');
  expect(launch).toHaveBeenCalledTimes(2);
  expect(relaunching).toHaveBeenCalledOnce();
});

it('reports the second launch failure without trying a third time', async () => {
  const launch = vi
    .fn<() => Promise<never>>()
    .mockRejectedValueOnce(new Error('first launch failed'))
    .mockRejectedValueOnce(new Error('second launch failed'));
  await expect(
    retryStudioLaunch(launch, {
      signal: new AbortController().signal,
      relaunching: vi.fn(),
      waitMs: 0,
    }),
  ).rejects.toThrow('second launch failed');
  expect(launch).toHaveBeenCalledTimes(2);
});

it('does not relaunch Studio when the app is shutting down', async () => {
  const operation = new AbortController();
  const launch = vi.fn(async () => {
    operation.abort();
    throw new Error('launch was interrupted');
  });
  const relaunching = vi.fn();
  await expect(
    retryStudioLaunch(launch, {
      signal: operation.signal,
      relaunching,
      waitMs: 0,
    }),
  ).rejects.toMatchObject({name: 'AbortError'});
  expect(launch).toHaveBeenCalledOnce();
  expect(relaunching).not.toHaveBeenCalled();
});

type Exec = (
  ...args: [
    program: string,
    args: readonly string[],
    options: ExecFileOptionsWithStringEncoding,
    done: (error: Error | null, stdout: string) => void,
  ]
) => void;
const mockExec = vi.hoisted(() => vi.fn<Exec>());
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFile: mockExec,
}));

beforeEach(() => {
  mockExec.mockReset();
  vi.stubEnv('SystemRoot', 'C:\\Windows');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it('removes only the dedicated Studio profile when its browsers are closed', async () => {
  const data = await makeTempDir();
  const profile = join(data, 'studio-browser');
  const other = join(data, 'other-profile');
  await mkdir(join(profile, 'msedge'), {recursive: true});
  await mkdir(join(profile, 'chrome'));
  await mkdir(other);
  await writeFile(join(other, 'Preferences'), 'keep');
  mockExec.mockImplementation((...[, , , done]) => {
    done(null, 'False\r\n');
  });

  const browser = new StudioBrowser(profile);
  await browser.signOut();

  expect(mockExec.mock.calls[0]?.[2]).toMatchObject({
    env: {LLP_STUDIO_PROFILE_ROOT: profile},
    windowsHide: true,
  });
  await expect(stat(profile)).rejects.toMatchObject({code: 'ENOENT'});
  await expect(readFile(join(other, 'Preferences'), 'utf8')).resolves.toBe(
    'keep',
  );
  await expect(browser.checkAccount()).resolves.toBe('signed-out');
});

it.each([
  {reply: 'True', reason: '브라우저가 열려 있습니다.'},
  {reply: '', reason: '실행 여부를 확인할 수 없습니다.'},
])(
  'preserves the Studio profile when the browser query returns "$reply"',
  async ({reply, reason}) => {
    const profile = join(await makeTempDir(), 'studio-browser');
    await mkdir(profile);
    const browser = new StudioBrowser(profile);
    mockExec.mockImplementation((...[, , , done]) => {
      done(null, reply);
    });

    await expect(browser.signOut()).rejects.toThrow(reason);
    expect((await stat(profile)).isDirectory()).toBe(true);
  },
);

it('refuses sign-out while another Studio operation owns the profile', async () => {
  const browser = new StudioBrowser(
    join(await makeTempDir(), 'studio-browser'),
  );
  const check = browser.checkAccount();
  await expect(browser.signOut()).rejects.toThrow('진행 중입니다.');
  await check;
  expect(mockExec).not.toHaveBeenCalled();
});
