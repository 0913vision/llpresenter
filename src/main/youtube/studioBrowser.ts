import {execFile, spawn, type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, stat} from 'node:fs/promises';
import {join, win32} from 'node:path';
import type {StudioAccount} from '@core/schema/youtube/youtubeIpc';
import {YoutubeError} from './failure';
import {studioBrowserPath} from './studioBrowserPath';
import {StudioCdp} from './studioCdp';
import {
  disableStudioChat,
  probeStudioAccount,
  STUDIO_STEP_TIMEOUT_MS,
  type StudioChatResult,
  type StudioPage,
} from './studioChat';
import {STUDIO_HOME, studioBroadcastUrl, studioPage} from './studioPage';

const CLOSE_TIMEOUT_MS = 1500;
const BROWSER_MISSING = 'Microsoft Edge 또는 Chrome을 찾지 못했습니다.';

function active(child: ChildProcess): boolean {
  return (
    child.pid !== undefined &&
    child.exitCode === null &&
    child.signalCode === null
  );
}

async function killTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || !active(child)) return;
  await new Promise<void>(resolve => {
    execFile(
      'taskkill.exe',
      ['/pid', String(pid), '/t', '/f'],
      {
        windowsHide: true,
        timeout: CLOSE_TIMEOUT_MS,
      },
      error => {
        if (error && active(child)) child.kill();
        resolve();
      },
    );
  });
}

async function closeHeadless(
  child: ChildProcess,
  cdp: StudioCdp | undefined,
): Promise<void> {
  if (cdp && active(child)) {
    const signal = AbortSignal.timeout(CLOSE_TIMEOUT_MS);
    const exited = once(child, 'exit', {signal}).catch(() => undefined);
    await cdp.closeBrowser(signal).catch(() => undefined);
    await exited;
  }
  await killTree(child);
}

class HeadlessSession implements AsyncDisposable {
  cdp: StudioCdp | undefined;
  private closing: Promise<void> | undefined;

  constructor(private readonly child: ChildProcess) {}

  [Symbol.asyncDispose](): Promise<void> {
    this.closing ??= closeHeadless(this.child, this.cdp).finally(() => {
      this.cdp?.[Symbol.dispose]();
    });
    return this.closing;
  }
}

async function readDebugPort(
  child: ChildProcess,
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stderr = child.stderr;
    let tail = '';
    function release(): void {
      stderr?.off('data', read);
      child.off('close', fail);
      child.off('error', fail);
      signal.removeEventListener('abort', fail);
    }
    function fail(): void {
      release();
      reject(new Error('Studio browser did not start'));
    }
    function read(chunk: Buffer): void {
      tail = (tail + chunk.toString()).slice(-4096);
      const match =
        /DevTools listening on ws:\/\/127\.0\.0\.1:(\d{1,5})\/devtools\/browser\//u.exec(
          tail,
        );
      if (!match) return;
      release();
      resolve(Number(match[1]));
    }
    stderr?.on('data', read);
    child.once('close', fail);
    child.once('error', fail);
    signal.addEventListener('abort', fail, {once: true});
  });
}

interface BrowserProfile {
  readonly exe: string;
  readonly directory: string;
}

/** Owns one dedicated Studio profile operation at a time. */
export class StudioBrowser {
  private operation: AbortController | undefined;
  private session: HeadlessSession | undefined;

  constructor(private readonly profileRoot: string) {}

  private async profile(): Promise<BrowserProfile> {
    const exe =
      process.platform === 'win32' ? await studioBrowserPath() : undefined;
    if (!exe) throw new YoutubeError(BROWSER_MISSING);
    return {
      exe,
      directory: join(
        this.profileRoot,
        win32.basename(exe, '.exe').toLowerCase(),
      ),
    };
  }

  private reserve(): AbortController {
    if (this.operation) {
      throw new YoutubeError('스튜디오 로그인을 마치고 브라우저를 닫으십시오.');
    }
    const operation = new AbortController();
    this.operation = operation;
    return operation;
  }

  private async headless<T>(
    {profile, url}: {readonly profile: BrowserProfile; readonly url: string},
    signal: AbortSignal,
    visit: (page: StudioPage, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    await mkdir(profile.directory, {recursive: true});
    signal.throwIfAborted();
    const child = spawn(
      profile.exe,
      [
        `--user-data-dir=${profile.directory}`,
        '--no-first-run',
        '--no-startup-window',
        '--no-error-dialogs',
        '--disable-background-mode',
        '--headless=new',
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
      ],
      {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']},
    );
    const startup = AbortSignal.any([
      signal,
      AbortSignal.timeout(STUDIO_STEP_TIMEOUT_MS),
    ]);
    const session = new HeadlessSession(child);
    this.session = session;
    try {
      await using resource = session;
      child.stderr.resume();
      const port = await readDebugPort(child, startup);
      const cdp = await StudioCdp.connect(port, startup);
      resource.cdp = cdp;
      signal.throwIfAborted();
      return await visit(studioPage(cdp, url), signal);
    } finally {
      this.session = undefined;
    }
  }

  async signIn(report: (status: StudioAccount) => void): Promise<void> {
    const operation = this.reserve();
    try {
      const profile = await this.profile();
      await mkdir(profile.directory, {recursive: true});
      operation.signal.throwIfAborted();
      const child = spawn(
        profile.exe,
        [
          `--user-data-dir=${profile.directory}`,
          '--no-first-run',
          '--disable-background-mode',
          '--new-window',
          STUDIO_HOME,
        ],
        {detached: true, stdio: 'ignore'},
      );
      const closed = once(child, 'close', {signal: operation.signal}).then(
        ([code]) => code === 0,
        () => false,
      );
      await once(child, 'spawn', {signal: operation.signal});
      child.unref();
      report('signing-in');
      void closed
        .then(async finished => {
          if (!operation.signal.aborted) {
            report(
              finished
                ? await this.account(profile, operation.signal)
                : 'unknown',
            );
          }
        })
        .catch(() => report('unknown'))
        .finally(() => {
          this.operation = undefined;
        });
    } catch (error) {
      this.operation = undefined;
      if (error instanceof YoutubeError) throw error;
      throw new YoutubeError('스튜디오 로그인 창을 열지 못했습니다.');
    }
  }

  private async account(
    profile: BrowserProfile,
    signal: AbortSignal,
  ): Promise<StudioAccount> {
    try {
      const signedIn = await this.headless(
        {profile, url: STUDIO_HOME},
        signal,
        probeStudioAccount,
      );
      return signedIn ? 'signed-in' : 'signed-out';
    } catch {
      return 'unknown';
    }
  }

  async checkAccount(): Promise<StudioAccount> {
    const operation = this.reserve();
    try {
      if (
        !(await stat(this.profileRoot).catch(() => undefined))?.isDirectory()
      ) {
        return 'signed-out';
      }
      const profile = await this.profile();
      if (
        !(await stat(profile.directory).catch(() => undefined))?.isDirectory()
      ) {
        return 'signed-out';
      }
      return await this.account(profile, operation.signal);
    } catch {
      return 'unknown';
    } finally {
      this.operation = undefined;
    }
  }

  async disableChat(broadcastId: string): Promise<StudioChatResult> {
    if (this.operation) return {status: 'failed', step: 'browser'};
    const operation = this.reserve();
    try {
      const profile = await this.profile();
      return await this.headless(
        {profile, url: studioBroadcastUrl(broadcastId)},
        operation.signal,
        disableStudioChat,
      );
    } catch {
      return {status: 'failed', step: 'browser'};
    } finally {
      this.operation = undefined;
    }
  }

  async dispose(): Promise<void> {
    this.operation?.abort();
    await this.session?.[Symbol.asyncDispose]();
  }
}
