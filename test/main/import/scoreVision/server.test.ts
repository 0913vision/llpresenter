import {ChildProcess, spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  LlmServer,
  VISION_MODEL_NAME,
  MMPROJ_NAME,
  resolvePaths,
  serverArgs,
} from '@main/import/scoreVision/server';
import {findLeftover} from '@main/import/scoreVision/leftover';
import {startMockLlm} from '@fixtures/main/llmHttp';

vi.mock('@main/import/scoreVision/leftover', () => ({findLeftover: vi.fn()}));
vi.mock('node:fs', () => ({existsSync: vi.fn(() => false)}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: vi.fn(),
}));

afterEach(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  vi.mocked(spawn).mockReset();
  vi.mocked(existsSync).mockReset().mockReturnValue(false);
});

function mockChild() {
  const child = new ChildProcess();
  const kill = vi.spyOn(child, 'kill').mockImplementation(() => {
    child.emit('exit', 0);
    return true;
  });
  vi.mocked(spawn).mockReturnValue(child);
  return {child, kill};
}

describe('local LLM server', () => {
  it('uses LoveLight with an exclusive environment override', () => {
    vi.stubEnv('LOCALAPPDATA', join('C:', 'data'));
    vi.stubEnv('LLP_LLM_HOME', '');
    const light = join('C:', 'data', 'LoveLight', 'llm');
    vi.mocked(existsSync).mockReturnValue(true);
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

  it('takes over a matching listener and waits for its exit before probing again', async () => {
    const exit = Promise.withResolvers<undefined>();
    const release = vi.fn(() => exit.promise);
    vi.mocked(findLeftover).mockResolvedValueOnce(release);
    const {port} = await startMockLlm((request, response) => {
      response.end(
        request.url === '/props'
          ? '{"modalities":{"vision":true}}'
          : '{"status":"ok"}',
      );
    });
    const server = new LlmServer({port});
    expect((await server.start()).available).toBe(true);
    expect(findLeftover).toHaveBeenCalledWith(server.paths.exePath, port);
    const stopping = server.release();
    const next = server.start();
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
    expect(release).toHaveBeenCalledOnce();
    expect(server.getState().status).toBe('stopped');
    exit.resolve(undefined);
    await stopping;
    expect((await next).available).toBe(true);
    expect(spawn).not.toHaveBeenCalled();
    await server.stop();
  });

  it('reuses a healthy HTTP server even without files and never kills it', async () => {
    const {port} = await startMockLlm((request, response) => {
      response.end(
        request.url === '/props'
          ? '{"modalities":{"vision":true}}'
          : '{"status":"ok"}',
      );
    });
    const server = new LlmServer({home: 'unused', port});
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
      vi.mocked(existsSync).mockImplementation(
        path => path !== missingPath[missing],
      );
      const {port} = await startMockLlm((_request, response) => {
        response.statusCode = 503;
        response.end('{}');
      });
      const server = new LlmServer({home: 'unused', port});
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
    vi.mocked(existsSync).mockImplementation(
      path =>
        String(path).startsWith(legacy) &&
        !String(path).endsWith(MMPROJ_NAME) &&
        !String(path).endsWith(VISION_MODEL_NAME),
    );
    const {port} = await startMockLlm((_request, response) =>
      response.end('{"status":"loading"}'),
    );
    const server = new LlmServer({port});
    try {
      expect((await server.start()).status).toBe('missing');
      expect(spawn).not.toHaveBeenCalled();
      expect(
        vi
          .mocked(existsSync)
          .mock.calls.every(([path]) => !String(path).startsWith(legacy)),
      ).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('spawns once with vision arguments, hides the window and stops its own child', async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    const {child, kill} = mockChild();
    let healthy = false;
    vi.mocked(spawn).mockImplementation(() => {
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
    const server = new LlmServer({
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
    expect(server.getState().status).toBe('stopped');
  });

  it('polls every 500 ms and fails at 180 seconds while retaining its child for quit', async () => {
    vi.useFakeTimers();
    vi.mocked(existsSync).mockReturnValue(true);
    const {kill} = mockChild();
    const fetchMock = vi.fn(async () => new Response('{"status":"loading"}'));
    vi.stubGlobal('fetch', fetchMock);
    const server = new LlmServer({home: 'unused'});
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
      vi.mocked(existsSync).mockReturnValue(true);
      const {child} = mockChild();
      vi.mocked(spawn).mockImplementation(() => {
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
      const server = new LlmServer({home: 'unused', port});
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
    const server = new LlmServer({home: 'unused', port});
    const start = server.start();
    await pending;
    await server.stop();
    expect(await start).toMatchObject({status: 'stopped', available: false});
    expect(spawn).not.toHaveBeenCalled();
  });

  it('retries a failed vision launch only on the next use', async () => {
    vi.mocked(existsSync).mockReturnValue(true);
    const first = mockChild().child;
    const second = mockChild().child;
    const third = mockChild().child;
    let healthy = false;
    vi.mocked(spawn)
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
    const server = new LlmServer({home: 'unused', port});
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
    vi.mocked(existsSync).mockReturnValue(true);
    const {kill} = mockChild();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"status":"loading"}')),
    );
    const server = new LlmServer({home: 'unused'});
    const start = server.start();
    await vi.advanceTimersByTimeAsync(0);
    await server.stop();
    expect(await start).toMatchObject({status: 'stopped'});
    expect(kill).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
