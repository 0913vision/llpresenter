import type {ChildProcess} from 'node:child_process';
import {serverOs, type ServerOs} from './serverOs';
import type {Logger} from '../../base/log';
import {dirname, join} from 'node:path';
import {
  parseLlmHealth,
  parseLlmProps,
} from '@core/schema/scoreVision/llmResponse';
import {fetchJson} from './http';

interface ServerState {
  readonly status: 'stopped' | 'missing' | 'starting' | 'ready' | 'failed';
  readonly available: boolean;
  readonly reason: string;
}

export const VISION_MODEL_NAME = 'Qwen3VL-4B-Instruct-Q4_K_M.gguf';
export const MMPROJ_NAME = 'mmproj-Qwen3VL-4B-Instruct-F16.gguf';
const HEALTH_TIMEOUT_MS = 180_000;
const HEALTH_INTERVAL_MS = 500;
const HEALTH_REQUEST_MS = 2_000;

export function resolvePaths(home = process.env['LLP_LLM_HOME']) {
  const local = process.env['LOCALAPPDATA'] ?? process.env['HOME'] ?? '.';
  if (home === '') home = undefined;
  const root = home ?? join(local, 'LoveLight', 'llm');
  return {
    home: root,
    exePath: join(root, 'llama', 'llama-server.exe'),
    modelPath: join(root, 'models', VISION_MODEL_NAME),
    mmprojPath: join(root, 'models', MMPROJ_NAME),
  };
}

export function serverArgs(
  paths: ReturnType<typeof resolvePaths>,
  port: number,
): string[] {
  return [
    '-m',
    paths.modelPath,
    '--mmproj',
    paths.mmprojPath,
    '--no-mmproj-offload',
    '-ngl',
    '99',
    '-lm',
    'none',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '-c',
    '2048',
    '-b',
    '512',
    '-ub',
    '64',
    '-t',
    '6',
    '-tb',
    '6',
    '--parallel',
    '1',
    '--cache-type-k',
    'q8_0',
    '--cache-type-v',
    'q8_0',
    '--no-webui',
  ];
}

async function probe(endpoint: string, signal: AbortSignal, timeoutMs: number) {
  try {
    const body = await fetchJson({
      url: `${endpoint}/health`,
      init: {},
      timeoutMs,
      signal,
    });
    const parsed = parseLlmHealth(body);
    return parsed.ok && parsed.value.status === 'ok';
  } catch {
    return false;
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, {once: true});
    if (signal.aborted) finish();
  });
}

/** Shares startup and waits for process exit before allowing a restart. */
export class LlmServer {
  readonly paths: ReturnType<typeof resolvePaths>;
  private vision = false;
  readonly endpoint: string;
  private readonly port: number;
  private readonly onStatusChange: (state: ServerState) => void;
  private state: ServerState = {
    status: 'stopped',
    available: false,
    reason: '',
  };
  private child: ChildProcess | null = null;
  private lifetime = new AbortController();
  private readonly os: ServerOs;
  private readonly log: Pick<Logger, 'warn'>;
  private adoptedPid: number | undefined;
  private warnedForeign = false;
  private cleanup: Promise<void> | undefined;
  private stopping: Promise<void> | undefined;
  private closed = false;
  private starting: Promise<ServerState> | null = null;

  constructor({
    home,
    os,
    log = console,
    port = 8080,
    onStatusChange = () => undefined,
  }: {
    readonly home?: string;
    readonly os?: ServerOs | undefined;
    readonly log?: Pick<Logger, 'warn'>;
    readonly port?: number;
    readonly onStatusChange?: (state: ServerState) => void;
  } = {}) {
    this.paths = resolvePaths(home);
    this.os = os ?? serverOs(this.paths.home);
    this.log = log;
    this.port = port;
    this.endpoint = `http://127.0.0.1:${port}`;
    this.onStatusChange = onStatusChange;
  }

  getState(): ServerState {
    return {...this.state};
  }

  private setStatus(status: ServerState['status'], reason = ''): void {
    this.state = {status, available: status === 'ready', reason};
    this.onStatusChange(this.getState());
  }

  start(): Promise<ServerState> {
    if (this.stopping) return this.stopping.then(() => this.start());
    if (this.closed || this.state.status === 'ready') {
      return Promise.resolve(this.getState());
    }
    this.starting ??= this.startInBackground().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  hasVision(): boolean {
    return this.state.available && this.vision;
  }

  async supportsVision(signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    let abort = (): void => undefined;
    try {
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new Error('Score recognition cancelled'));
        signal.addEventListener('abort', abort, {once: true});
      });
      await Promise.race([this.start(), cancelled]);
      signal.throwIfAborted();
      return this.hasVision();
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }

  private async checkVision(signal: AbortSignal): Promise<void> {
    try {
      const props = await fetchJson({
        url: `${this.endpoint}/props`,
        init: {},
        timeoutMs: HEALTH_REQUEST_MS,
        signal,
      });
      const parsed = parseLlmProps(props);
      this.vision = parsed.ok && parsed.value.modalities.vision;
    } catch {
      this.vision = false;
    }
    signal.throwIfAborted();
  }

  private async adopt(signal: AbortSignal): Promise<void> {
    const record = await this.os.read().catch((error: unknown) => {
      this.log.warn('Cannot read score vision server record', error);
      return undefined;
    });
    signal.throwIfAborted();
    if (record?.port === this.port && this.os.alive(record.pid)) {
      this.adoptedPid = record.pid;
    } else if (!this.warnedForeign) {
      this.log.warn('Using a score vision server we do not own', this.port);
      this.warnedForeign = true;
    }
  }

  private async complete(): Promise<boolean> {
    const {exePath, modelPath, mmprojPath} = this.paths;
    const files = await Promise.all(
      [exePath, modelPath, mmprojPath].map(path => this.os.exists(path)),
    );
    return files.every(Boolean);
  }

  private async startInBackground(): Promise<ServerState> {
    const signal = this.lifetime.signal;
    try {
      await this.cleanup;
      if (await probe(this.endpoint, signal, HEALTH_REQUEST_MS)) {
        await this.adopt(signal);
        await this.checkVision(signal);
        this.setStatus('ready');
        return this.getState();
      }
      signal.throwIfAborted();
      await this.os.remove();
      const complete = await this.complete();
      signal.throwIfAborted();
      if (!complete) {
        this.setStatus(
          'missing',
          'Missing llama-server.exe, vision model or mmproj',
        );
      } else if (!(await this.launch(signal, Date.now() + HEALTH_TIMEOUT_MS))) {
        await this.killChild();
      }
    } catch (error) {
      await this.killChild();
      if (!signal.aborted) this.setStatus('failed', String(error));
    }
    return this.getState();
  }

  private async launch(
    signal: AbortSignal,
    deadline: number,
  ): Promise<boolean> {
    const paths = this.paths;
    this.setStatus('starting');
    const child = this.os.spawn(paths.exePath, serverArgs(paths, this.port), {
      cwd: dirname(paths.exePath),
      windowsHide: true,
      stdio: 'ignore',
    });
    this.child = child;
    const failed = (reason: string): void => {
      if (this.child !== child) return;
      this.child = null;
      this.cleanup = Promise.resolve(this.starting)
        .then(() => this.os.remove())
        .catch((error: unknown) => {
          this.log.warn('Cannot remove score vision server record', error);
        });
      if (!signal.aborted) this.setStatus('failed', reason);
    };
    child.once('error', error => failed(error.message));
    child.once('exit', code => failed(`Server exited (code ${code})`));
    if (child.pid === undefined) {
      this.child = null;
      throw new Error('Score vision server failed to spawn');
    }
    await this.os.write({
      pid: child.pid,
      port: this.port,
      startedAt: Date.now(),
    });
    while (Date.now() < deadline && this.child === child) {
      signal.throwIfAborted();
      const healthy = await probe(
        this.endpoint,
        signal,
        Math.min(HEALTH_REQUEST_MS, deadline - Date.now()),
      );
      signal.throwIfAborted();
      if (this.child !== child) break;
      if (healthy) {
        await this.checkVision(signal);
        if (this.child !== child) return false;
        this.setStatus('ready');
        return true;
      }
      await pause(
        Math.min(HEALTH_INTERVAL_MS, Math.max(0, deadline - Date.now())),
        signal,
      );
    }
    if (this.child === child) {
      this.setStatus('failed', 'Health check timed out');
    }
    return false;
  }

  private async killChild(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (!child) return;
    const exited = new Promise<void>(resolve => child.once('exit', resolve));
    child.kill();
    await exited;
    await this.os.remove();
  }

  release(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.lifetime.abort();
    this.setStatus('stopped');
    this.stopping = this.finishRelease().finally(() => {
      this.lifetime = new AbortController();
      this.stopping = undefined;
    });
    return this.stopping;
  }

  private async finishRelease(): Promise<void> {
    await this.starting;
    await this.killChild();
    await this.cleanup;
    if (this.adoptedPid === undefined) return;
    const pid = this.adoptedPid;
    this.adoptedPid = undefined;
    if (this.os.alive(pid)) this.os.kill(pid);
    await this.os.remove();
  }

  stop(): Promise<void> {
    this.closed = true;
    return this.release();
  }
}
