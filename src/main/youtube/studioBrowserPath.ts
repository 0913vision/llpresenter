import {execFile} from 'node:child_process';
import {stat} from 'node:fs/promises';
import {win32} from 'node:path';

const BROWSERS = [
  {exe: 'msedge.exe', folder: 'Microsoft\\Edge'},
  {exe: 'chrome.exe', folder: 'Google\\Chrome'},
];
const APP_PATHS = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths';
const REG_QUERY_TIMEOUT_MS = 2_000;

async function registryPath(key: string): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile(
      'reg.exe',
      ['query', key, '/ve'],
      {windowsHide: true, timeout: REG_QUERY_TIMEOUT_MS, maxBuffer: 8192},
      (error, stdout) => {
        const path = /^.*\bREG_SZ\s+([^\r\n]+)$/mu.exec(stdout)?.[1]?.trim();
        resolve(error ? undefined : path?.replace(/^"(.*)"$/u, '$1'));
      },
    );
  });
}

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined))?.isFile() === true;
}

/** Finds a supported installed Windows browser, preferring Edge. */
export async function studioBrowserPath({
  env = process.env,
  readRegistry = registryPath,
  exists = isFile,
}: {
  readonly env?: NodeJS.ProcessEnv;
  readonly readRegistry?: typeof registryPath;
  readonly exists?: typeof isFile;
} = {}): Promise<string | undefined> {
  const roots = [
    env['ProgramFiles(x86)'],
    env['ProgramFiles'],
    env['ProgramW6432'],
    env['LOCALAPPDATA'],
  ];
  for (const {exe, folder} of BROWSERS) {
    const [user, machine] = await Promise.all(
      ['HKCU', 'HKLM'].map(hive =>
        readRegistry(`${hive}\\${APP_PATHS}\\${exe}`),
      ),
    );
    const candidates = [
      user,
      machine,
      ...roots.map(
        root => root && win32.join(root, folder, 'Application', exe),
      ),
    ];
    for (const path of new Set(candidates)) {
      if (
        path &&
        /^[a-z]:\\/iu.test(path) &&
        win32.basename(path).toLowerCase() === exe &&
        (await exists(path))
      ) {
        return path;
      }
    }
  }
  return undefined;
}
