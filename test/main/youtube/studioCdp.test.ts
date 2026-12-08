import {once} from 'node:events';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {expect, it, vi} from 'vitest';
import {StudioCdp} from '@main/youtube/studioCdp';

const LOOPBACK = '127.0.0.1';

async function choosePort(): Promise<number> {
  const server = createServer();
  server.listen(0, LOOPBACK);
  await once(server, 'listening');
  const address = server.address();
  const closed = once(server, 'close');
  server.close();
  await closed;
  if (address === null || typeof address === 'string') {
    throw new Error('Expected a loopback port');
  }
  return address.port;
}

it('retries DevTools discovery while the local server starts listening', async () => {
  const requested = vi.fn();
  const port = await choosePort();
  await using server = createServer((request, response) => {
    requested(request.url);
    response.writeHead(404).end();
  });
  const checked = expect(
    StudioCdp.connect(port, AbortSignal.timeout(2000)),
  ).rejects.toThrow('Could not open a Studio DevTools target');
  await delay(60);
  server.listen(port, LOOPBACK);
  await checked;
  expect(requested).toHaveBeenCalledExactlyOnceWith('/json/version');
});

it('keeps the refusal code when DevTools is unreachable through the startup deadline', async () => {
  const port = await choosePort();
  await expect(
    StudioCdp.connect(port, AbortSignal.timeout(150)),
  ).rejects.toThrow('Studio DevTools did not respond (ECONNREFUSED)');
});
