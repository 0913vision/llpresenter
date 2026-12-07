import {expect, it, vi} from 'vitest';
import {studioBrowserPath} from '@main/youtube/studioBrowserPath';

const ROOT = 'C:\\Program Files';
const EDGE = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

it('prefers an installed Edge in Program Files to Chrome in App Paths', async () => {
  const readRegistry = vi.fn(async (key: string) =>
    key.endsWith('chrome.exe') ? CHROME : undefined,
  );
  const exists = vi.fn(
    async (file: string) => file === EDGE || file === CHROME,
  );
  await expect(
    studioBrowserPath({env: {ProgramFiles: ROOT}, readRegistry, exists}),
  ).resolves.toBe(EDGE);
  expect(exists).toHaveBeenCalledExactlyOnceWith(EDGE);
});

it('skips invalid App Paths and falls back to the installed Chrome', async () => {
  const readRegistry = vi.fn(async (key: string) =>
    key.endsWith('msedge.exe') ? '\\network\\msedge.exe' : CHROME,
  );
  const exists = vi.fn(async (file: string) => file === CHROME);
  await expect(
    studioBrowserPath({env: {}, readRegistry, exists}),
  ).resolves.toBe(CHROME);
  expect(exists).toHaveBeenCalledExactlyOnceWith(CHROME);
});

it('reports when Edge and Chrome are missing', async () => {
  await expect(
    studioBrowserPath({
      env: {ProgramFiles: ROOT},
      readRegistry: vi.fn().mockResolvedValue(undefined),
      exists: vi.fn().mockResolvedValue(false),
    }),
  ).resolves.toBeUndefined();
});
