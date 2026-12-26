import {mkdir, readdir, rmdir, lstat} from 'node:fs/promises';
import {basename, join, relative, sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {freeName} from '@core/common/freeName';
import {
  mediaParent,
  reservedFolder,
  MEDIA_DEPTH,
  validMediaName,
} from '@core/schema/media/mediaPath';
import type {FolderCommand, MediaDocument} from '@core/schema/media/mediaEdit';
import {freePath} from '../../base/files/freePath';
import {realPathInside} from '../../base/files/insideRoots';
import {managedFile, renameFile, namedFile} from './mediaFileNames';
import type {MediaChange} from './mediaEdits';

export interface Move {
  readonly from: string;
  readonly to: string;
  readonly directory?: boolean;
}
export interface DiskChange {
  readonly change: MediaChange;
  readonly apply: () => Promise<void>;
  readonly rollback: () => Promise<void>;
  readonly inverse?: readonly Move[];
}

function local(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

export function fileChanges(
  root: string,
  change: MediaChange,
  moves: readonly Move[],
): DiskChange {
  const paths = new Map(moves.map(({from, to}) => [from.toLowerCase(), to]));
  const [first] = moves;
  const items = change.value.items.map(item => {
    const file = managedFile(root, item);
    if (!file) return item;
    const to =
      first?.directory &&
      file.toLowerCase().startsWith(first.from.toLowerCase() + sep)
        ? join(first.to, relative(first.from, file))
        : paths.get(file.toLowerCase());
    return to ? namedFile(root, item, to) : item;
  });
  const completed: Move[] = [];
  return {
    change: {...change, value: {...change.value, items}},
    inverse: moves.map(({from, to}) => ({from: to, to: from})),
    apply: async () => {
      for (const move of moves) {
        await renameFile(root, move);
        completed.push(move);
      }
    },
    rollback: async () => {
      for (const {from, to} of completed.reverse()) {
        await renameFile(root, {
          from: to,
          to: from,
          directory: first?.directory ?? false,
        });
      }
    },
  };
}

async function checkFolder(
  root: string,
  document: MediaDocument,
  path: string,
): Promise<void> {
  if (!path) return;
  const absolute = join(root, path);
  if (
    reservedFolder(path) ||
    !document.folders?.includes(path) ||
    !(await lstat(absolute)).isDirectory() ||
    !(await realPathInside(absolute, [root]))
  ) {
    throw new Error('Invalid media folder');
  }
}

export async function planFolderChange(
  root: string,
  document: MediaDocument,
  {
    command,
    history,
    trash,
  }: {
    command: FolderCommand;
    history: ReadonlyMap<string, readonly Move[]>;
    trash: (path: string) => Promise<void>;
  },
): Promise<DiskChange | null> {
  const {value} = document;
  if (command.kind === 'move' || command.kind === 'replay') {
    return planMove(root, document, {command, history});
  }
  if (command.kind === 'create' || command.kind === 'restore') {
    const parent =
      command.kind === 'create' ? command.parent : mediaParent(command.folder);
    await checkFolder(root, document, parent);
    const names = await readdir(join(root, parent));
    const name =
      command.kind === 'create'
        ? freeName('새 폴더', new Set(names))
        : basename(command.folder);
    const id = parent ? `${parent}/${name}` : name;
    if (
      reservedFolder(id) ||
      id.split('/').length > MEDIA_DEPTH ||
      names.some(entry => entry.toLowerCase() === name.toLowerCase())
    ) {
      throw new Error('Invalid folder name');
    }
    const path = join(root, id);
    let made = false;
    return {
      change: {id, value},
      apply: async () => {
        await mkdir(path);
        made = true;
      },
      rollback: async () => {
        if (made) await rmdir(path);
      },
    };
  }
  await checkFolder(root, document, command.folder);
  const from = join(root, command.folder);
  if (command.kind === 'delete') {
    return {
      change: {id: command.folder, value},
      apply: async () => {
        if ((await readdir(from)).length) {
          throw new Error('Folder is not empty');
        }
        await trash(from);
      },
      rollback: async () => {
        await mkdir(from).catch((error: unknown) => {
          if (!(
            error instanceof Error &&
            'code' in error &&
            error.code === 'EEXIST'
          )) {
            throw error;
          }
        });
      },
    };
  }
  const parent = mediaParent(command.folder);
  const id = parent ? `${parent}/${command.name}` : command.name;
  if (!validMediaName(command.name) || reservedFolder(id)) {
    throw new Error('Invalid folder name');
  }
  if (id === command.folder) return null;
  const plan = fileChanges(root, {id, value}, [
    {from, to: join(root, id), directory: true},
  ]);
  return {change: plan.change, apply: plan.apply, rollback: plan.rollback};
}

async function planMove(
  root: string,
  document: MediaDocument,
  {
    command,
    history,
  }: {
    command: Extract<FolderCommand, {kind: 'move' | 'replay'}>;
    history: ReadonlyMap<string, readonly Move[]>;
  },
): Promise<DiskChange | null> {
  const {value} = document;
  const moves: Move[] = [];
  const listed = new Set(
    value.items.map(item => managedFile(root, item)?.toLowerCase()),
  );
  if (command.kind === 'replay') {
    const inverse = history.get(command.token);
    if (!inverse) throw new Error('Expired media move');
    for (const move of inverse) {
      if (!listed.has(move.from.toLowerCase())) {
        throw new Error('Media changed');
      }
      await checkFolder(root, document, mediaParent(local(root, move.to)));
      moves.push(move);
    }
  } else {
    await checkFolder(root, document, command.folder);
    const target = join(root, command.folder);
    const reserved = new Set<string>();
    const byId = new Map(value.items.map(item => [item.id, item]));
    const sources = new Set<string>();
    for (const id of command.ids) {
      const item = byId.get(id);
      const from = item && managedFile(root, item);
      if (!from || reservedFolder(local(root, from))) {
        throw new Error('Invalid media file');
      }
      if (
        sources.has(from.toLowerCase()) ||
        mediaParent(local(root, from)) === command.folder
      ) {
        continue;
      }
      sources.add(from.toLowerCase());
      const to = await freePath(target, basename(from), reserved);
      if (!to) throw new Error('No free media name');
      moves.push({from, to});
    }
  }
  return moves.length
    ? fileChanges(root, {id: randomUUID(), value}, moves)
    : null;
}
