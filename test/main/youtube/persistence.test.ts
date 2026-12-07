import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {youtubePersistence} from '@main/youtube/persistence';

describe('broadcast recovery file', () => {
  it('restores the saved identity and refuses malformed data', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'llp-youtube-'));
    try {
      const file = join(folder, 'broadcast.json');
      const store = youtubePersistence(
        file,
        Promise.resolve(null),
        async () => ({
          ok: false,
          error: {reason: 'not-found', message: 'unavailable'},
        }),
      );
      const saved = {
        broadcastId: 'broadcast',
        serviceId: 'service',
        streamId: 'stream',
        bound: true,
      };
      expect(await store.readBroadcast()).toBeNull();
      await store.writeBroadcast(saved);
      expect(await store.readBroadcast()).toEqual(saved);
      await writeFile(file, JSON.stringify({...saved, recordFromStart: false}));
      expect(await store.readBroadcast()).toEqual(saved);
      await writeFile(file, '{"broadcastId":""}');
      await expect(store.readBroadcast()).rejects.toThrow();
      await store.writeBroadcast(null);
      expect(await store.readBroadcast()).toBeNull();
    } finally {
      await rm(folder, {recursive: true, force: true});
    }
  });
});
