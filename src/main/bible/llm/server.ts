import {spawn, type ChildProcess} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import type {BibleAiState} from '@core/schema/bible/bibleAi';
import {parseLlmHealth, parseLlmProps} from '@core/schema/bible/llmResponse';
import {fetchJson} from './http';

/**
 * The file name of the language model, in the `models` folder of the local
 * server.
 */
export const MODEL_NAME = 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf';
export const VISION_MODEL_NAME = 'Qwen3VL-4B-Instruct-Q4_K_M.gguf';
export const MMPROJ_NAME = 'mmproj-Qwen3VL-4B-Instruct-F16.gguf';
const HEALTH_TIMEOUT_MS = 180_000;
const HEALTH_INTERVAL_MS = 500;
const HEALTH_REQUEST_MS = 2_000;

function pathsAt(home: string, vision = false) {
  return {
    home,
    exePath: join(home, 'llama', 'llama-server.exe'),
    modelPath: join(home, 'models', vision ? VISION_MODEL_NAME : MODEL_NAME),
    mmprojPath: vision ? join(home, 'models', MMPROJ_NAME) : undefined,
  };
}

function complete(paths: ReturnType<typeof pathsAt>): boolean {
  return (
    existsSync(paths.exePath) &&
    existsSync(paths.modelPath) &&
    (paths.mmprojPath === undefined || existsSync(paths.mmprojPath))
  );
}

function installations(home = process.env['LLP_LLM_HOME']) {
  if (home === '') home = undefined;
  const local = process.env['LOCALAPPDATA'] ?? process.env['HOME'] ?? '.';
  const preferred = home ?? join(local, 'LoveLight', 'llm');
  const vision = pathsAt(preferred, true);
  const text = pathsAt(home ?? join(local, 'copible', 'llm'));
  return [vision, text].filter(complete);
}

/** Prefers a complete vision installation, then the text installation. */
export function resolvePaths(home = process.env['LLP_LLM_HOME']) {
  if (home === '') home = undefined;
  return (
    installations(home)[0] ??
    pathsAt(
      home ??
        join(
          process.env['LOCALAPPDATA'] ?? process.env['HOME'] ?? '.',
          'copible',
          'llm',
        ),
    )
  );
}

export function serverArgs(
  paths: ReturnType<typeof pathsAt>,
  port: number,
): string[] {
  const vision = paths.mmprojPath !== undefined;
  return [
    '-m',
    paths.modelPath,
    ...(paths.mmprojPath === undefined
      ? []
      : [
          '--mmproj',
          paths.mmprojPath,
          '--no-mmproj-offload',
          '-ngl',
          '99',
          '-lm',
          'none',
        ]),
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    ...(vision ? [] : ['-ngl', '99', '--no-mmap']),
    '-c',
    '2048',
    '-b',
    '512',
    '-ub',
    '64',
    '-t',
    vision ? '6' : '1',
    '-tb',
    vision ? '6' : '1',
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

/** Starts without blocking the app and kills only a child this instance owns. */
export class LlmServer {
  readonly paths: ReturnType<typeof resolvePaths>;
  private readonly home: string | undefined;
  private vision = false;
  readonly endpoint: string;
  private readonly port: number;
  private readonly onStatusChange: (state: BibleAiState) => void;
  private state: BibleAiState = {
    status: 'stopped',
    available: false,
    reason: '',
  };
  private child: ChildProcess | null = null;
  private readonly lifetime = new AbortController();
  private starting: Promise<BibleAiState> | null = null;

  constructor({
    home,
    port = 8080,
    onStatusChange = () => undefined,
  }: {
    readonly home?: string;
    readonly port?: number;
    readonly onStatusChange?: (state: BibleAiState) => void;
  } = {}) {
    this.home = home;
    this.paths = resolvePaths(home);
    this.port = port;
    this.endpoint = `http://127.0.0.1:${port}`;
    this.onStatusChange = onStatusChange;
  }

  getState(): BibleAiState {
    return {...this.state};
  }

  private setStatus(status: BibleAiState['status'], reason = ''): void {
    this.state = {status, available: status === 'ready', reason};
    this.onStatusChange(this.getState());
  }

  start(): Promise<BibleAiState> {
    if (this.lifetime.signal.aborted || this.state.status === 'ready') {
      return Promise.resolve(this.getState());
    }
    this.starting ??= this.startInBackground().finally(() => {
      this.starting = null;
    });
    return this.starting;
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
      return this.state.available && this.vision;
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

  private async startInBackground(): Promise<BibleAiState> {
    const signal = this.lifetime.signal;
    try {
      if (await probe(this.endpoint, signal, HEALTH_REQUEST_MS)) {
        await this.checkVision(signal);
        this.setStatus('ready');
        return this.getState();
      }
      signal.throwIfAborted();
      const candidates = installations(this.home);
      if (candidates.length === 0) {
        this.setStatus('missing', `Missing llama-server.exe or ${MODEL_NAME}`);
      }
      const deadline = Date.now() + HEALTH_TIMEOUT_MS;
      for (const paths of candidates) {
        signal.throwIfAborted();
        if (Date.now() >= deadline) break;
        if (await this.tryLaunch(paths, signal, deadline)) break;
        this.killChild();
      }
    } catch (error) {
      if (!signal.aborted) this.setStatus('failed', String(error));
    }
    return this.getState();
  }

  private async tryLaunch(
    paths: ReturnType<typeof pathsAt>,
    signal: AbortSignal,
    deadline: number,
  ): Promise<boolean> {
    try {
      return await this.launch(paths, signal, deadline);
    } catch (error) {
      if (!signal.aborted) this.setStatus('failed', String(error));
      return false;
    }
  }

  private async launch(
    paths: ReturnType<typeof pathsAt>,
    signal: AbortSignal,
    deadline: number,
  ): Promise<boolean> {
    this.setStatus('starting');
    const child = spawn(paths.exePath, serverArgs(paths, this.port), {
      cwd: dirname(paths.exePath),
      windowsHide: true,
      stdio: 'ignore',
    });
    this.child = child;
    const failed = (reason: string): void => {
      if (this.child !== child || signal.aborted) return;
      this.child = null;
      this.setStatus('failed', reason);
    };
    child.once('error', error => failed(error.message));
    child.once('exit', code => failed(`Server exited (code ${code})`));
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

  private killChild(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
  }

  stop(): void {
    this.lifetime.abort();
    this.setStatus('stopped');
    this.killChild();
  }
}
