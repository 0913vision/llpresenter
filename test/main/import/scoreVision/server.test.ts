import {ChildProcess} from 'node:child_process';
import {dirname, join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  LlmServer,
  VISION_MODEL_NAME,
  MMPROJ_NAME,
  resolvePaths,
  serverArgs,
} from '@main/import/scoreVision/server';
import type {ServerOs} from '@main/import/scoreVision/serverOs';
import {startScoreVision} from '@main/import/scoreVision/start';
import {startMockLlm} from '@fixtures/main/llmHttp';

const spawn = vi.fn<ServerOs['spawn']>();
const exists = vi.fn<ServerOs['exists']>();
const os = {
  spawn,
  exists: exists,
  read: vi.fn<ServerOs['read']>(),
  write: vi.fn<ServerOs['write']>(),
  remove: vi.fn<ServerOs['remove']>(),
  alive: vi.fn<ServerOs['alive']>(),
  kill: vi.fn<ServerOs['kill']>(),
};
const log = {info: vi.fn(), warn: vi.fn(), error: vi.fn(), flush: vi.fn()};

afterEach(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  vi.resetAllMocks();
  os.read.mockResolvedValue(undefined);
  os.write.mockResolvedValue(undefined);
  os.remove.mockResolvedValue(undefined);
  exists.mockReset().mockResolvedValue(false);
});

function mockChild() {
  const child = new ChildProcess();
  Object.defineProperty(child, 'pid', {value: 123});
  const kill = vi.spyOn(child, 'kill').mockImplementation(() => {
    child.emit('exit', 0);
    return true;
  });
  spawn.mockReturnValue(child);
  return {child, kill};
}

describe('local LLM server', () => {
  it('uses LoveLight with an exclusive environment override', () => {
    vi.stubEnv('LOCALAPPDATA', join('C:', 'data'));
    vi.stubEnv('LLP_LLM_HOME', '');
    const light = join('C:', 'data', 'LoveLight', 'llm');
    exists.mockResolvedValue(true);
    expect(resolvePaths().home).toBe(light);
    expect(serverArgs(resolvePaths(), 8080)).toEqual([
      '-m',
      resolvePaths().modelPath,
      '--mmproj',
      join(light, 'models', MMPROJ_NAME),
      '--no-mmproj-offload',
      '-ngl',
      '99',
      '-lm',
      'none',
      '--host',
      '127.0.0.1',
      '--port',
      '8080',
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
    ]);
    vi.stubEnv('LLP_LLM_HOME', join('C:', 'override'));
    expect(resolvePaths().home).toBe(join('C:', 'override'));
    expect(resolvePaths(join('C:', 'explicit')).home).toBe(
      join('C:', 'explicit'),
    );
  });

  it('adopts a live recorded server and removes its record on quit', async () => {
    const {port} = await startMockLlm((_request, response) =>
      response.end('{"status":"ok"}'),
    );
    os.read.mockResolvedValue({pid: 123, port, startedAt: 1});
    os.alive.mockReturnValue(true);
    const server = new LlmServer({os, log, port});
    expect((await server.start()).available).toBe(true);
    expect(os.alive).toHaveBeenCalledWith(123);
    expect(spawn).not.toHaveBeenCalled();
    await server.stop();
    await server.stop();
    expect(os.kill).toHaveBeenCalledExactlyOnceWith(123);
    expect(os.remove).toHaveBeenCalledOnce();
  });

  it('stops an adopted server after three idle minutes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"status":"ok","modalities":{"vision":true}}'),
      ),
    );
    os.read.mockResolvedValue({pid: 123, port: 8080, startedAt: 1});
    os.alive.mockReturnValue(true);
    const {vision, stop} = startScoreVision({
      os,
      log,
      isLive: () => false,
      subscribe: () => vi.fn(),
    });
    expect(await vision.available(new AbortController().signal)).toBe(true);
    await vi.advanceTimersByTimeAsync(179999);
    expect(os.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(os.kill).toHaveBeenCalledExactlyOnceWith(123);
    expect(os.remove).toHaveBeenCalledOnce();
    await stop();
  });

  it.each(['dead pid', 'wrong port'])(
    'leaves the listener alone with a %s',
    async reason => {
      const {port} = await startMockLlm((_request, response) =>
        response.end('{"status":"ok"}'),
      );
      os.read.mockResolvedValue({
        pid: 123,
        port: reason === 'wrong port' ? port + 1 : port,
        startedAt: 1,
      });
      os.alive.mockReturnValue(reason === 'wrong port');
      const server = new LlmServer({os, log, port});
      expect((await server.start()).available).toBe(true);
      await server.stop();
      expect(os.kill).not.toHaveBeenCalled();
      expect(os.remove).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  it('reuses a healthy HTTP server even without files and never kills it', async () => {
    const {port} = await startMockLlm((request, response) => {
      response.end(
        request.url === '/props'
          ? '{"modalities":{"vision":true}}'
          : '{"status":"ok"}',
      );
    });
    const server = new LlmServer({os, log, home: 'unused', port});
    try {
      expect(await server.start()).toEqual({
        status: 'ready',
        available: true,
        reason: '',
      });
      expect(spawn).not.toHaveBeenCalled();
      expect(await server.supportsVision(new AbortController().signal)).toBe(
        true,
      );
    } finally {
      await server.stop();
    }
    expect(server.getState().status).toBe('stopped');
    expect(os.alive).not.toHaveBeenCalled();
    expect(os.kill).not.toHaveBeenCalled();
    expect(os.remove).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledOnce();
    const retry = new LlmServer({os, log, port});
    await retry.start();
    await retry.release();
    await retry.start();
    await retry.stop();
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it.each(['exe', 'model', 'mmproj'] as const)(
    'reports missing %s files without spawning',
    async missing => {
      const paths = resolvePaths('unused');
      const missingPath = {
        exe: paths.exePath,
        model: paths.modelPath,
        mmproj: paths.mmprojPath,
      };
      exists.mockImplementation(async path => path !== missingPath[missing]);
      const {port} = await startMockLlm((_request, response) => {
        response.statusCode = 503;
        response.end('{}');
      });
      const server = new LlmServer({os, log, home: 'unused', port});
      try {
        expect(await server.start()).toMatchObject({
          status: 'missing',
          available: false,
        });
        expect(spawn).not.toHaveBeenCalled();
      } finally {
        await server.stop();
      }
    },
  );

  it('ignores a text-only install in the legacy directory', async () => {
    vi.stubEnv('LOCALAPPDATA', join('C:', 'data'));
    vi.stubEnv('LLP_LLM_HOME', '');
    const legacy = join('C:', 'data', 'copible', 'llm');
    exists.mockImplementation(
      async path =>
        path.startsWith(legacy) &&
        !path.endsWith(MMPROJ_NAME) &&
        !path.endsWith(VISION_MODEL_NAME),
    );
    const {port} = await startMockLlm((_request, response) =>
      response.end('{"status":"loading"}'),
    );
    const server = new LlmServer({os, log, port});
    try {
      expect((await server.start()).status).toBe('missing');
      expect(spawn).not.toHaveBeenCalled();
      expect(
        vi
          .mocked(exists)
          .mock.calls.every(([path]) => !path.startsWith(legacy)),
      ).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('spawns once with vision arguments, hides the window and stops its own child', async () => {
    exists.mockResolvedValue(true);
    const {child, kill} = mockChild();
    let healthy = false;
    spawn.mockImplementation(() => {
      healthy = true;
      return child;
    });
    const {port} = await startMockLlm((request, response) =>
      response.end(
        request.url === '/props'
          ? '{"modalities":{"vision":true}}'
          : JSON.stringify({status: healthy ? 'ok' : 'loading'}),
      ),
    );
    const states: string[] = [];
    os.read.mockResolvedValue({pid: 456, port, startedAt: 1});
    const server = new LlmServer({
      os,
      log,
      home: join('C:', 'data', 'llm'),
      port,
      onStatusChange: state => states.push(state.status),
    });
    try {
      const start = server.start();
      expect(server.start()).toBe(start);
      expect(await start).toMatchObject({status: 'ready', available: true});
      expect(await server.supportsVision(new AbortController().signal)).toBe(
        true,
      );
      expect(states).toEqual(['starting', 'ready']);
      expect(os.remove).toHaveBeenCalledOnce();
      expect(os.remove).toHaveBeenCalledBefore(spawn);
      expect(os.write).toHaveBeenCalledOnce();
      const record = os.write.mock.calls[0]?.[0];
      expect(record).toMatchObject({pid: 123, port});
      expect(record?.startedAt).toBeGreaterThan(0);
      expect(spawn).toHaveBeenCalledExactlyOnceWith(
        server.paths.exePath,
        serverArgs(server.paths, port),
        {
          cwd: dirname(server.paths.exePath),
          windowsHide: true,
          stdio: 'ignore',
        },
      );
    } finally {
      await server.stop();
      await server.stop();
    }
    expect(kill).toHaveBeenCalledOnce();
    child.emit('exit', 0);
    expect(os.remove).toHaveBeenCalledTimes(2);
    expect(server.getState().status).toBe('stopped');
  });

  it('cleans up after an exit during the record write', async () => {
    exists.mockResolvedValue(true);
    const {child} = mockChild();
    const write = Promise.withResolvers<undefined>();
    os.write.mockReturnValue(write.promise);
    const {port} = await startMockLlm((_request, response) =>
      response.end('{"status":"loading"}'),
    );
    const server = new LlmServer({os, log, port});
    const start = server.start();
    await vi.waitFor(() => expect(os.write).toHaveBeenCalledOnce());
    child.emit('exit', 1);
    expect(os.remove).toHaveBeenCalledOnce();
    write.resolve(undefined);
    expect((await start).status).toBe('failed');
    await server.stop();
    expect(os.remove).toHaveBeenCalledTimes(2);
  });

  it('polls every 500 ms and fails at 180 seconds while retaining its child for quit', async () => {
    vi.useFakeTimers();
    exists.mockResolvedValue(true);
    const {kill} = mockChild();
    const fetchMock = vi.fn(async () => new Response('{"status":"loading"}'));
    vi.stubGlobal('fetch', fetchMock);
    const server = new LlmServer({os, log, home: 'unused'});
    try {
      const start = server.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(499);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(179_500);
      expect(await start).toMatchObject({
        status: 'failed',
        available: false,
        reason: 'Health check timed out',
      });
    } finally {
      await server.stop();
    }
    expect(kill).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['throw', 'error', 'exit'])(
    'handles a spawn %s without an uncaught failure',
    async failure => {
      exists.mockResolvedValue(true);
      const {child} = mockChild();
      spawn.mockImplementation(() => {
        if (failure === 'throw') throw new Error('spawn failed');
        queueMicrotask(() =>
          failure === 'error'
            ? child.emit('error', new Error('spawn failed'))
            : child.emit('exit', 1),
        );
        return child;
      });
      const {port} = await startMockLlm((_request, response) =>
        response.end('{"status":"loading"}'),
      );
      const server = new LlmServer({os, log, home: 'unused', port});
      try {
        expect(await server.start()).toMatchObject({
          status: 'failed',
          available: false,
        });
      } finally {
        await server.stop();
      }
    },
  );

  it('cannot become ready or spawn after quit during the initial probe', async () => {
    let reached: () => void = () => undefined;
    const pending = new Promise<void>(resolve => {
      reached = resolve;
    });
    const {port} = await startMockLlm((_request, response) => {
      reached();
      response.writeHead(200);
      response.write('{');
    });
    const server = new LlmServer({os, log, home: 'unused', port});
    const start = server.start();
    await pending;
    await server.stop();
    expect(await start).toMatchObject({status: 'stopped', available: false});
    expect(spawn).not.toHaveBeenCalled();
  });

  it('retries a failed vision launch only on the next use', async () => {
    exists.mockResolvedValue(true);
    const first = mockChild().child;
    const second = mockChild().child;
    const third = mockChild().child;
    let healthy = false;
    spawn
      .mockImplementationOnce(() => {
        queueMicrotask(() => first.emit('exit', 1));
        return first;
      })
      .mockImplementationOnce(() => {
        healthy = true;
        return second;
      })
      .mockImplementationOnce(() => {
        healthy = true;
        return third;
      });
    const {port} = await startMockLlm((request, response) => {
      response.end(
        request.url === '/props'
          ? '{"modalities":{"vision":false}}'
          : JSON.stringify({status: healthy ? 'ok' : 'loading'}),
      );
    });
    const server = new LlmServer({os, log, home: 'unused', port});
    try {
      expect((await server.start()).available).toBe(false);
      expect(spawn).toHaveBeenCalledTimes(1);
      expect((await server.start()).available).toBe(true);
      expect(spawn).toHaveBeenCalledTimes(2);
      expect(await server.supportsVision(new AbortController().signal)).toBe(
        false,
      );
      healthy = false;
      second.emit('exit', 1);
      expect((await server.start()).available).toBe(true);
      expect(spawn).toHaveBeenCalledTimes(3);
    } finally {
      await server.stop();
    }
  });

  it('aborts health polling on quit without a later timeout failure', async () => {
    vi.useFakeTimers();
    exists.mockResolvedValue(true);
    const {kill} = mockChild();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"status":"loading"}')),
    );
    const server = new LlmServer({os, log, home: 'unused'});
    const start = server.start();
    await vi.advanceTimersByTimeAsync(0);
    await server.stop();
    expect(await start).toMatchObject({status: 'stopped'});
    expect(kill).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
