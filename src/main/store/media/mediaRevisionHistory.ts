import type {MediaDocument, MediaEdit} from '@core/schema/media/mediaEdit';
import type {MediaList} from '@core/schema/media/mediaList';
import {mediaParent} from '@core/schema/media/mediaPath';
import {relative, sep} from 'node:path';
import type {Move} from './folderChanges';
import {managedFile} from './mediaFileNames';

export const MEDIA_HISTORY_LIMIT = 128;
type RevisionEdit = Extract<MediaEdit, {baseRevision: number}>;

interface Changes {
  readonly keys: Set<string>;
  readonly folders: Set<string>;
  readonly files: Set<string>;
}

function changedRows<T extends {id: string}>(
  before: readonly T[],
  after: readonly T[],
) {
  const previous = new Map(before.map(row => [row.id, row]));
  const changed: T[] = [];
  for (const row of after) {
    const old = previous.get(row.id);
    previous.delete(row.id);
    if (old === row || (old && JSON.stringify(old) === JSON.stringify(row))) {
      continue;
    }
    if (old) changed.push(old);
    changed.push(row);
  }
  return [...changed, ...previous.values()];
}

function local(root: string, file: string) {
  return relative(root, file).split(sep).join('/').toLowerCase();
}

function changesBetween(
  root: string,
  before: MediaDocument,
  {value, folders}: {value: MediaList; folders: readonly string[]},
): Changes {
  const keys = new Set<string>();
  const files = new Set<string>();
  const paths = new Set(before.folders);
  const next = new Set(folders);
  const changedFolders = paths.symmetricDifference(next);
  for (const item of changedRows(before.value.items, value.items)) {
    keys.add(`item:${item.id}`);
    const file = managedFile(root, item);
    if (file) files.add(local(root, file));
  }
  for (const row of changedRows(before.value.playlists, value.playlists)) {
    keys.add(`media:${row.id}`);
  }
  for (const row of changedRows(
    before.value.audioPlaylists,
    value.audioPlaylists,
  )) {
    keys.add(`audio:${row.id}`);
  }
  return {
    keys,
    files,
    folders: new Set([...changedFolders].map(path => path.toLowerCase())),
  };
}

function overlaps(changes: Changes, folder: string) {
  if (!folder) return false;
  const path = folder.toLowerCase();
  for (const changed of changes.folders) {
    if (
      path === changed ||
      path.startsWith(`${changed}/`) ||
      changed.startsWith(`${path}/`)
    ) {
      return true;
    }
  }
  for (const file of changes.files) {
    if (file.startsWith(`${path}/`)) return true;
  }
  return false;
}

function conflicts(
  changes: Changes,
  edit: RevisionEdit,
  replay: readonly string[],
) {
  switch (edit.type) {
    case 'media.properties.update':
      return changes.keys.has(`item:${edit.mediaId}`);
    case 'media.playlist.update':
      return (
        changes.keys.has(`${edit.playlist.kind}:${edit.playlist.value.id}`) ||
        edit.playlist.value.items.some(id => changes.keys.has(`item:${id}`))
      );
    case 'media.folder': {
      const command = edit.command;
      switch (command.kind) {
        case 'create':
          return overlaps(changes, command.parent);
        case 'rename': {
          const parent = mediaParent(command.folder);
          const destination = parent
            ? `${parent}/${command.name}`
            : command.name;
          return (
            overlaps(changes, command.folder) || overlaps(changes, destination)
          );
        }
        case 'delete':
        case 'restore':
          return overlaps(changes, command.folder);
        case 'move':
          return (
            overlaps(changes, command.folder) ||
            command.ids.some(id => changes.keys.has(`item:${id}`))
          );
        case 'replay':
          return replay.some(
            file =>
              changes.files.has(file) || overlaps(changes, mediaParent(file)),
          );
      }
    }
  }
}

export class MediaRevisionHistory {
  private readonly recent: Changes[] = [];

  constructor(private readonly root: string) {}

  record(before: MediaDocument, value: MediaList, folders: readonly string[]) {
    this.recent.push(changesBetween(this.root, before, {value, folders}));
    if (this.recent.length > MEDIA_HISTORY_LIMIT) this.recent.shift();
  }

  accepts(
    current: number,
    edit: RevisionEdit,
    moves: ReadonlyMap<string, readonly Move[]>,
  ) {
    const distance = current - edit.baseRevision;
    if (distance === 0) return true;
    if (
      !Number.isInteger(distance) ||
      distance < 0 ||
      distance > this.recent.length
    ) {
      return false;
    }
    const replay =
      edit.type === 'media.folder' && edit.command.kind === 'replay'
        ? (moves.get(edit.command.token) ?? []).flatMap(({from, to}) => [
            local(this.root, from),
            local(this.root, to),
          ])
        : [];
    return !this.recent
      .slice(-distance)
      .some(change => conflicts(change, edit, replay));
  }
}
