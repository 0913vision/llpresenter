import {spawn, type ChildProcess, type SpawnOptions} from 'node:child_process';
import {access, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {
  parseServerRecord,
  type ServerRecord,
} from '@core/schema/scoreVision/serverRecord';
import {writeFileAtomically} from '../../base/files/atomicWrite';

export interface ServerOs {
  exists(path: string): Promise<boolean>;
  spawn(exe: string, args: string[], options: SpawnOptions): ChildProcess;
  read(): Promise<ServerRecord | undefined>;
  write(record: ServerRecord): Promise<void>;
  remove(): Promise<void>;
  alive(pid: number): boolean;
  kill(pid: number): void;
}

export function serverOs(home: string): ServerOs {
  const file = join(home, 'server.json');
  return {
    exists: path =>
      access(path).then(
        () => true,
        () => false,
      ),
    spawn,
    async read() {
      const text = await readFile(file, 'utf8').catch((error: unknown) => {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ) {
          return;
        }
        throw error;
      });
      if (text === undefined) return;
      const parsed = parseServerRecord(JSON.parse(text));
      return parsed.ok ? parsed.value : undefined;
    },
    async write(record) {
      const result = await writeFileAtomically(file, JSON.stringify(record));
      if (!result.ok) throw new Error(result.error.message);
    },
    remove: () => rm(file, {force: true}),
    alive(pid) {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    },
    kill: pid => {
      process.kill(pid);
    },
  };
}
