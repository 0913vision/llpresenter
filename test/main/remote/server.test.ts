import {afterEach, expect, it, vi} from 'vitest';
import {request, ServerResponse} from 'node:http';
import {RemoteServer} from '@main/remote/server';

const servers: RemoteServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  vi.useRealTimers();
});

it.each([1000, 1001])(
  'warns only over the limit for a %i ms request',
  async taken => {
    const warn = vi.fn();
    const server = new RemoteServer({
      diagnostics: {warn},
      handle: async () => {
        vi.advanceTimersByTime(taken);
        return {ok: true};
      },
      status: () => ({}),
      subscribe: () => () => undefined,
      info: vi.fn(),
      warn: vi.fn(),
    });
    servers.push(server);
    const port = await server.listen(0);
    vi.useFakeTimers({toFake: ['performance']});
    const response = await fetch(`http://127.0.0.1:${port}/v1/version`, {
      headers: {'X-LLP-Client': 'test'},
    });
    await response.json();
    if (taken > 1000) {
      expect(warn).toHaveBeenCalledWith('slow remote request', {
        kind: 'version',
        taken,
      });
    } else {
      expect(warn).not.toHaveBeenCalled();
    }
  },
);

it('reports a pending request when the server closes its connection', async () => {
  const warn = vi.fn();
  const server = new RemoteServer({
    diagnostics: {warn},
    handle: async () => {
      server.close();
      return {ok: true};
    },
    status: () => ({}),
    subscribe: () => () => undefined,
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const port = await server.listen(0);
  await expect(
    fetch(`http://127.0.0.1:${port}/v1/version`, {
      headers: {'X-LLP-Client': 'test'},
    }),
  ).rejects.toThrow();
  await vi.waitFor(() => {
    expect(warn).toHaveBeenCalledWith(
      'remote connection closed with pending request',
      {kind: 'version'},
    );
  });
});

async function openStatusStream(port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const connection = request(
      {
        host: '127.0.0.1',
        port,
        path: '/v1/status/updates',
        headers: {'X-LLP-Client': 'test'},
      },
      response => {
        response.on('error', reject);
        response.once('data', () => resolve());
        response.resume();
      },
    );
    connection.on('error', reject);
    connection.end();
  });
}

async function startHeartbeatServer() {
  vi.useFakeTimers({
    toFake: [
      'Date',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  });
  let changed: () => void = () => undefined;
  const server = new RemoteServer({
    handle: async () => ({ok: true}),
    status: () => ({}),
    subscribe: listener => {
      changed = listener;
      return () => undefined;
    },
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const write = vi.spyOn(ServerResponse.prototype, 'write');
  const port = await server.listen(0);
  return {port, write, changed};
}

it('sends a heartbeat on time after a state write just after a tick', async () => {
  const {port, write, changed} = await startHeartbeatServer();
  await openStatusStream(port);
  vi.advanceTimersByTime(15_001);
  expect(write).toHaveBeenLastCalledWith(': heartbeat\n\n');
  changed();
  vi.advanceTimersByTime(0);
  expect(write).toHaveBeenCalledTimes(3);
  expect(write).toHaveBeenLastCalledWith('data: {"ok":true,"data":{}}\n\n');

  vi.advanceTimersByTime(14_999);
  expect(write).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(1_000);
  expect(write).toHaveBeenCalledTimes(4);
  expect(write).toHaveBeenLastCalledWith(': heartbeat\n\n');
});

it('sends heartbeats independently to streams opened at different times', async () => {
  const {port, write} = await startHeartbeatServer();
  await openStatusStream(port);
  vi.advanceTimersByTime(1);
  await openStatusStream(port);
  const [first, second] = write.mock.contexts;
  expect(first).not.toBe(second);

  vi.advanceTimersByTime(14_999);
  expect(write).toHaveBeenCalledTimes(3);
  expect(write).toHaveBeenLastCalledWith(': heartbeat\n\n');
  expect(write.mock.contexts.at(-1)).toBe(first);
  vi.advanceTimersByTime(1_000);
  expect(write).toHaveBeenCalledTimes(4);
  expect(write).toHaveBeenLastCalledWith(': heartbeat\n\n');
  expect(write.mock.contexts.at(-1)).toBe(second);
});

it('binds to loopback and answers a validated request', async () => {
  const handle = vi.fn(async () => ({ok: true as const, value: {version: 1}}));
  const server = new RemoteServer({
    handle,
    status: () => ({}),
    subscribe: () => () => undefined,
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const port = await server.listen(0);
  const response = await fetch(`http://127.0.0.1:${port}/v1/version`, {
    headers: {'X-LLP-Client': 'test'},
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ok: true, data: {version: 1}});
  expect(handle).toHaveBeenCalledWith({kind: 'version'});
  const malformed = await fetch(`http://127.0.0.1:${port}/v1/version`);
  expect(malformed.status).toBe(400);
});

it('streams an initial state and the latest change, then closes on shutdown', async () => {
  let changed: () => void = () => undefined;
  let value = 1;
  const server = new RemoteServer({
    handle: async () => ({ok: true}),
    status: () => ({value}),
    subscribe: listener => {
      changed = listener;
      return () => undefined;
    },
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const port = await server.listen(0);
  const chunks: string[] = [];
  await new Promise<void>((resolve, reject) => {
    const connection = request(
      {
        host: '127.0.0.1',
        port,
        path: '/v1/status/updates',
        headers: {'X-LLP-Client': 'test'},
      },
      response => {
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          chunks.push(chunk);
          if (chunks.length === 1) {
            value = 2;
            changed();
          } else {
            server.close();
            resolve();
          }
        });
        response.on('error', reject);
      },
    );
    connection.on('error', reject);
    connection.end();
  });
  expect(chunks.join('')).toContain('"value":1');
  expect(chunks.join('')).toContain('"value":2');
});

it('coalesces changes and sends a heartbeat while idle', async () => {
  let changed: () => void = () => undefined;
  let value = 1;
  const server = new RemoteServer(
    {
      handle: async () => ({ok: true}),
      status: () => ({value}),
      subscribe: listener => {
        changed = listener;
        return () => undefined;
      },
      info: vi.fn(),
      warn: vi.fn(),
    },
    {interval: 60, heartbeat: 30},
  );
  servers.push(server);
  const port = await server.listen(0);
  let received = '';
  await new Promise<void>((resolve, reject) => {
    const connection = request(
      {
        host: '127.0.0.1',
        port,
        path: '/v1/status/updates',
        headers: {'X-LLP-Client': 'test'},
      },
      response => {
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          received += chunk;
          if (received.includes('"value":1') && value === 1) {
            value = 2;
            changed();
            value = 3;
            changed();
          }
          if (
            received.includes('"value":3') &&
            received.includes(': heartbeat')
          ) {
            server.close();
            resolve();
          }
        });
        response.on('error', reject);
      },
    );
    connection.on('error', reject);
    connection.end();
  });
  expect(received).not.toContain('"value":2');
});

it('answers every documented route through the application boundary', async () => {
  const handle = vi.fn(async () => ({ok: true as const}));
  const server = new RemoteServer({
    handle,
    status: () => ({}),
    subscribe: () => () => undefined,
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const port = await server.listen(0);
  const root = `http://127.0.0.1:${port}/v1/`;
  const headers = {'X-LLP-Client': 'test', 'Content-Type': 'application/json'};
  for (const path of [
    'version',
    'commands',
    'service',
    'macros',
    'props',
    'timers',
    'messages',
    'screens',
    'status',
  ]) {
    expect((await fetch(root + path, {headers})).status).toBe(200);
  }
  for (const path of [
    'commands/show.next',
    'service/items/a/show',
    'macros/a/run',
    'props/a/toggle',
    'timers/a/start',
    'timers/a/pause',
    'timers/a/reset',
    'messages/a/show',
    'messages/a/clear',
    'audio/toggle',
    'audio/next',
    'audio/previous',
    'clear/all',
    'clear/slide',
    'clear/media',
    'clear/prop',
    'clear/audio',
    'clear/message',
  ]) {
    expect((await fetch(root + path, {method: 'POST', headers})).status).toBe(
      200,
    );
  }
  expect(
    (
      await fetch(`${root}stage/message`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({text: 'Notice'}),
      })
    ).status,
  ).toBe(200);
  expect(
    (await fetch(`${root}stage/message`, {method: 'DELETE', headers})).status,
  ).toBe(200);
  expect(
    (
      await fetch(`${root}screens/a`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({on: true}),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await fetch(`${root}screens/a`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({on: 'yes'}),
      })
    ).status,
  ).toBe(400);
});

it('maps refusals and closes the port when switched off', async () => {
  const server = new RemoteServer({
    handle: async () => ({ok: false, code: 'not-ready'}),
    status: () => ({}),
    subscribe: () => () => undefined,
    info: vi.fn(),
    warn: vi.fn(),
  });
  const port = await server.listen(0);
  const url = `http://127.0.0.1:${port}/v1/commands/show.next`;
  const reply = await fetch(url, {
    method: 'POST',
    headers: {'X-LLP-Client': 'test'},
  });
  expect(reply.status).toBe(503);
  expect(await reply.json()).toMatchObject({
    ok: false,
    error: {code: 'not-ready'},
  });
  server.close();
  await expect(
    fetch(url, {method: 'POST', headers: {'X-LLP-Client': 'test'}}),
  ).rejects.toThrow();
});

it('rejects rebinding hosts and all browser origins before routing', async () => {
  const handle = vi.fn(async () => ({ok: true as const}));
  const server = new RemoteServer({
    handle,
    status: () => ({}),
    subscribe: () => () => undefined,
    info: vi.fn(),
    warn: vi.fn(),
  });
  servers.push(server);
  const port = await server.listen(0);
  async function call(
    host: string,
    origin?: string,
  ): Promise<{status: number | undefined; body: string}> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/v1/version',
          headers: {
            Host: host,
            'X-LLP-Client': 'test',
            ...(origin === undefined ? {} : {Origin: origin}),
          },
        },
        res => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            body += chunk;
          });
          res.on('end', () => resolve({status: res.statusCode, body}));
        },
      );
      req.on('error', reject);
      req.end();
    });
  }
  for (const [host, origin] of [
    [`evil.example:${port}`, undefined],
    [`127.0.0.1:${port + 1}`, undefined],
    [`127.0.0.1:${port}`, 'http://127.0.0.1'],
    [`localhost:${port}`, 'null'],
  ] as const) {
    const result = await call(host, origin);
    expect(result.status).toBe(403);
    expect(JSON.parse(result.body)).toMatchObject({
      ok: false,
      error: {code: 'forbidden'},
    });
  }
  expect((await call(`127.0.0.1:${port}`)).status).toBe(200);
  expect((await call(`localhost:${port}`)).status).toBe(200);
  expect(handle).toHaveBeenCalledTimes(2);
});
