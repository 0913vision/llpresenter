import {execFile, spawn, type ChildProcess} from 'node:child_process';
import {addAbortListener, once} from 'node:events';
import {mkdir, rm, stat} from 'node:fs/promises';
import {join, win32} from 'node:path';
import type {
  StudioAccount,
  StudioChatStep,
} from '@core/schema/youtube/youtubeIpc';
import {InTurn} from '@core/common/inTurn';
import {YoutubeError} from './failure';
import {studioBrowserPath} from './studioBrowserPath';
import {StudioCdp} from './studioCdp';
import type {StudioFailurePictures} from './studioFailurePicture';
import {
  applyStudioSettings,
  readStudioSettings,
  probeStudioAccount,
  STUDIO_STEP_TIMEOUT_MS,
  type StudioSettings,
  type StudioSettingsResult,
  type StudioProgress,
  type StudioResult,
} from './studioChat';
import {STUDIO_HOME, studioBroadcastUrl, studioPage} from './studioPage';
import {StudioTimeline} from './studioTimeline';

const CLOSE_TIMEOUT_MS = 1500;
/** Studio's desktop layout; headless Edge otherwise opens at about 756x488. */
const HEADLESS_WINDOW_SIZE = '1920,1080';
const BROWSER_MISSING = 'Microsoft Edge 또는 Chrome을 찾지 못했습니다.';
const SIGN_OUT_BUSY =
  '스튜디오 로그아웃을 완료하지 못했습니다. 다른 스튜디오 작업이 진행 중입니다. 작업을 마치고 스튜디오 브라우저를 닫은 뒤 다시 시도하십시오.';
const BROWSER_QUERY_TIMEOUT_MS = 5000;
const STUDIO_BROWSER_QUERY = String.raw`
$ErrorActionPreference = 'Stop'
$root = [regex]::Escape($env:LLP_STUDIO_PROFILE_ROOT)
$pattern = '(?:^|\s)\x22?--user-data-dir=\x22?' + $root + '\\(?:msedge|chrome)\x22?(?:\s|$)'
$filter = 'Name = ''msedge.exe'' OR Name = ''chrome.exe'''
$processes = Get-CimInstance -ClassName Win32_Process -Filter $filter -Property CommandLine
[bool]($processes | Where-Object { $_.CommandLine -match $pattern } | Select-Object -First 1)
`;

async function hasStudioBrowser(
  profileRoot: string,
  signal: AbortSignal,
): Promise<boolean> {
  const root = process.env['SystemRoot'];
  if (!root || !win32.isAbsolute(root)) {
    throw new Error('Windows directory unavailable');
  }
  const powershell = win32.join(
    root,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const output = await new Promise<string>((resolve, reject) => {
    execFile(
      powershell,
      ['-NoProfile', '-NonInteractive', '-Command', STUDIO_BROWSER_QUERY],
      {
        encoding: 'utf8',
        env: {...process.env, LLP_STUDIO_PROFILE_ROOT: profileRoot},
        maxBuffer: 8192,
        signal,
        timeout: BROWSER_QUERY_TIMEOUT_MS,
        windowsHide: true,
      },
      (error, stdout) => {
        if (error) {
          reject(new Error('Studio browser query failed', {cause: error}));
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
  if (output === 'True') return true;
  if (output === 'False') return false;
  throw new Error('Invalid Studio browser query result');
}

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

  constructor(
    private readonly child: ChildProcess,
    private readonly timeline: StudioTimeline,
  ) {}

  [Symbol.asyncDispose](): Promise<void> {
    this.closing ??= this.timeline.time('browser.close', async () => {
      try {
        await closeHeadless(this.child, this.cdp);
      } finally {
        this.cdp?.[Symbol.dispose]();
      }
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

interface StudioRun {
  readonly signal?: AbortSignal | undefined;
  readonly progress?: StudioProgress | undefined;
  readonly result?: StudioResult | undefined;
  readonly timeline?: StudioTimeline | undefined;
  readonly apiSetupDone?: Promise<void> | undefined;
}

async function waitForStudioGate<T>(
  target: T | Promise<T>,
  signal: AbortSignal,
): Promise<T | undefined> {
  signal.throwIfAborted();
  const aborted = Promise.withResolvers<undefined>();
  const listener = addAbortListener(signal, () => aborted.resolve(undefined));
  try {
    return await Promise.race([target, aborted.promise]);
  } finally {
    listener[Symbol.dispose]();
  }
}

export async function retryStudioLaunch<T>(
  launch: () => Promise<T>,
  {
    signal,
    relaunching,
  }: {
    readonly signal: AbortSignal;
    readonly relaunching: () => void;
  },
): Promise<T> {
  signal.throwIfAborted();
  try {
    return await launch();
  } catch {
    signal.throwIfAborted();
    relaunching();
    return launch();
  }
}

/** Owns one dedicated Studio profile operation at a time. */
export class StudioBrowser {
  private operation: AbortController | undefined;
  private session: HeadlessSession | undefined;
  private readonly settingsTurns = new InTurn();

  constructor(
    private readonly profileRoot: string,
    private readonly reportTimings?: (
      broadcastId: string | undefined,
      milliseconds: ReturnType<StudioTimeline['snapshot']>,
    ) => void,
    private readonly failurePictures?: StudioFailurePictures,
  ) {}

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

  private reserve(
    busyReason = '스튜디오 로그인을 마치고 브라우저를 닫으십시오.',
  ): AbortController {
    if (this.operation) {
      throw new YoutubeError(busyReason);
    }
    const operation = new AbortController();
    this.operation = operation;
    return operation;
  }

  private async headless<T>(
    profile: BrowserProfile,
    {
      signal,
      timeline = new StudioTimeline(),
    }: {signal: AbortSignal; timeline?: StudioTimeline},
    visit: (cdp: StudioCdp, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const child = await timeline.time('browser.spawn', async () => {
      await mkdir(profile.directory, {recursive: true});
      signal.throwIfAborted();
      return spawn(
        profile.exe,
        [
          `--user-data-dir=${profile.directory}`,
          '--no-first-run',
          '--no-startup-window',
          '--no-error-dialogs',
          '--disable-background-mode',
          '--headless=new',
          `--window-size=${HEADLESS_WINDOW_SIZE}`,
          '--remote-debugging-address=127.0.0.1',
          '--remote-debugging-port=0',
        ],
        {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']},
      );
    });
    const session = new HeadlessSession(child, timeline);
    const startup = AbortSignal.any([
      signal,
      AbortSignal.timeout(STUDIO_STEP_TIMEOUT_MS),
    ]);
    this.session = session;
    try {
      await using resource = session;
      child.stderr.resume();
      const cdp = await timeline.time('browser.connect', async () => {
        const port = await readDebugPort(child, startup);
        return StudioCdp.connect(port, startup);
      });
      resource.cdp = cdp;
      signal.throwIfAborted();
      return await visit(cdp, signal);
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

  /** Removes the dedicated profile only after verifying it is idle. */
  async signOut(): Promise<void> {
    const operation = this.reserve(SIGN_OUT_BUSY);
    try {
      const running = await hasStudioBrowser(
        this.profileRoot,
        operation.signal,
      ).catch((cause: unknown) => {
        throw new YoutubeError(
          '스튜디오 로그아웃을 완료하지 못했습니다. 브라우저 실행 여부를 확인할 수 없습니다. 앱을 다시 시작한 뒤 다시 시도하십시오.',
          {cause},
        );
      });
      if (running) {
        throw new YoutubeError(
          '스튜디오 로그아웃을 완료하지 못했습니다. 스튜디오 브라우저가 열려 있습니다. 브라우저를 닫은 뒤 다시 시도하십시오.',
        );
      }
      try {
        operation.signal.throwIfAborted();
        await rm(this.profileRoot, {recursive: true, force: true});
      } catch (cause) {
        throw new YoutubeError(
          '스튜디오 로그아웃을 완료하지 못했습니다. 전용 프로필 폴더를 삭제할 수 없습니다. 폴더 접근 권한을 확인한 뒤 다시 시도하십시오.',
          {cause},
        );
      }
    } finally {
      this.operation = undefined;
    }
  }

  private async account(
    profile: BrowserProfile,
    signal: AbortSignal,
  ): Promise<StudioAccount> {
    try {
      const signedIn = await this.headless(
        profile,
        {signal},
        async (cdp, signal) => {
          const page = await cdp.openTab(
            AbortSignal.any([
              signal,
              AbortSignal.timeout(STUDIO_STEP_TIMEOUT_MS),
            ]),
          );
          return probeStudioAccount(studioPage(page, STUDIO_HOME), signal);
        },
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

  applySettings(
    target: string | Promise<string | undefined>,
    settings: StudioSettings | 'read',
    run: StudioRun = {},
  ): Promise<StudioSettingsResult | undefined> {
    const timeline = run.timeline ?? new StudioTimeline();
    const queued = timeline.start('browser.queue');
    return this.settingsTurns
      .run(() => {
        queued();
        return this.applyInTurn(target, settings, {...run, timeline});
      })
      .finally(async () => {
        const [id] = await Promise.all([
          Promise.resolve(target).catch(() => undefined),
          run.apiSetupDone,
        ]);
        this.reportTimings?.(id, timeline.snapshot());
      });
  }

  private async applyInTurn(
    target: string | Promise<string | undefined>,
    settings: StudioSettings | 'read',
    run: StudioRun & {readonly timeline: StudioTimeline},
  ): Promise<StudioSettingsResult | undefined> {
    const failed = {status: 'failed', step: 'browser'} as const;
    if (run.signal?.aborted) return undefined;
    if (this.operation) return {chat: failed, comments: failed, replay: failed};
    const operation = this.reserve();
    const signal = run.signal
      ? AbortSignal.any([operation.signal, run.signal])
      : operation.signal;
    const {timeline} = run;
    try {
      const profile = await timeline.time('browser.profile', () =>
        this.profile(),
      );
      return await retryStudioLaunch(
        () =>
          this.headless(profile, {signal, timeline}, async cdp => {
            const broadcastId = await timeline.time('studioTarget', () =>
              waitForStudioGate(target, signal),
            );
            if (!broadcastId || signal.aborted) return undefined;
            return this.visitSettings(cdp, {
              broadcastId,
              settings,
              run,
              signal,
            });
          }),
        {
          signal,
          relaunching: () => timeline.mark('Relaunching'),
        },
      );
    } catch (error) {
      const result = {
        ...failed,
        detail: error instanceof Error ? error.message : undefined,
      };
      return {chat: result, comments: result, replay: failed};
    } finally {
      this.operation = undefined;
    }
  }

  private async visitSettings(
    cdp: StudioCdp,
    {
      broadcastId,
      settings,
      run,
      signal,
    }: {
      broadcastId: string;
      settings: StudioSettings | 'read';
      run: StudioRun & {readonly timeline: StudioTimeline};
      signal: AbortSignal;
    },
  ): Promise<StudioSettingsResult> {
    const {timeline, progress, result, apiSetupDone} = run;
    const pictures = this.failurePictures;
    const url = studioBroadcastUrl(broadcastId);
    const openTab = async (role?: 'dialog' | 'replay') => {
      const timing = `${role ?? 'browser'}.tab`;
      const tab = await timeline.time(timing, () =>
        cdp.openTab(
          AbortSignal.any([
            signal,
            AbortSignal.timeout(STUDIO_STEP_TIMEOUT_MS),
          ]),
        ),
      );
      return {
        page: studioPage(tab, url),
        captureFailure: pictures
          ? (step: StudioChatStep, signal: AbortSignal) =>
              pictures.capture(
                tab,
                {videoId: broadcastId, step, tab: role},
                signal,
              )
          : undefined,
        close: () =>
          tab.closeTab(AbortSignal.timeout(CLOSE_TIMEOUT_MS)).catch(() => {
            timeline.mark(`${role ?? 'browser'}.closeTab failed`);
          }),
      };
    };
    if (settings === 'read') {
      const {page, captureFailure} = await openTab();
      return readStudioSettings(page, signal, {
        progress,
        result,
        timeline,
        captureFailure,
      });
    }
    if (apiSetupDone) {
      await timeline.time('waitForApiSetup', () =>
        waitForStudioGate(apiSetupDone, signal),
      );
    }
    signal.throwIfAborted();
    const dialog = await openTab('dialog');
    const replay = await openTab('replay');
    return applyStudioSettings({dialog, replay}, signal, {
      ...settings,
      progress,
      result,
      timeline,
    });
  }

  async dispose(): Promise<void> {
    this.operation?.abort();
    await this.session?.[Symbol.asyncDispose]();
  }
}
