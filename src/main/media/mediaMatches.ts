import {basename} from 'node:path';
import type {MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {FolderFile, MediaScan} from './mediaScan';

interface Entry {
  readonly path: string;
  readonly item: Pick<MediaItem, 'id' | 'kind'> & {readonly size?: number};
  readonly retired?: true;
}

interface Identity {
  readonly path: string;
  readonly kind: MediaItem['kind'];
  readonly size: number;
  readonly modified?: number;
  readonly parent?: string;
}

/** Only one candidate per physical path, even when several items use it. */
function identities(entries: readonly Entry[]): Map<string, Identity> {
  const result = new Map<string, Identity>();
  for (const {path, item} of entries) {
    if (item.size === undefined) continue;
    result.set(path.toLowerCase(), {path, kind: item.kind, size: item.size});
  }
  return result;
}

type Rule = (file: Identity) => string | undefined;

const bySize: Rule = file => JSON.stringify([file.kind, file.size]);
const byName: Rule = file =>
  JSON.stringify([basename(file.path).toLowerCase(), file.kind, file.size]);
const byTime: Rule = file =>
  file.modified === undefined
    ? undefined
    : JSON.stringify([file.kind, file.size, file.modified]);
const byFolder: Rule = file =>
  file.parent === undefined
    ? undefined
    : JSON.stringify([file.parent, byTime(file)]);

function unique<T>(
  files: ReadonlyMap<string, T>,
  signature: (file: T) => string | undefined,
) {
  const result = new Map<string, string | null>();
  for (const [path, file] of files) {
    const key = signature(file);
    if (key !== undefined) result.set(key, result.has(key) ? null : path);
  }
  return result;
}

/** Each pass consumes only pairs that are unique on both sides. */
function match(
  gone: Map<string, Identity>,
  arrived: Map<string, FolderFile>,
  rules: readonly Rule[],
): Map<string, string> {
  const pairs = new Map<string, string>();
  for (const rule of rules) {
    const old = unique(gone, rule);
    const fresh = unique(arrived, rule);
    for (const [key, from] of old) {
      const to = fresh.get(key);
      if (!from || !to) continue;
      pairs.set(from, to);
      gone.delete(from);
      arrived.delete(to);
    }
  }
  return pairs;
}

/** Match files once, then restore every item of a returning file in removal order. */
export function mediaMatches(
  previous: MediaScan | undefined,
  current: MediaScan,
  {
    listed = [],
    removed = [],
    blocked = new Set<string>(),
    settling = new Set<string>(),
  }: {
    readonly listed?: readonly Entry[];
    readonly removed?: readonly Entry[];
    readonly blocked?: ReadonlySet<string>;
    readonly settling?: ReadonlySet<string>;
  },
) {
  const active = new Set(listed.map(entry => entry.path.toLowerCase()));
  const records = new Set(removed.map(entry => entry.path.toLowerCase()));
  const retiredEntries = removed.filter(entry => entry.retired);
  const retiredPaths = new Set(
    retiredEntries.map(entry => entry.path.toLowerCase()),
  );
  const saved = identities(listed);
  const paths = new Map<string, string>();
  const arrived = new Map<string, FolderFile>();
  const available = new Map<string, FolderFile>();
  const returning = new Map<string, string>();
  for (const [path, file] of current.files) {
    if (blocked.has(path)) continue;
    if (active.has(path)) paths.set(path, file.path);
    else if (records.has(path)) returning.set(path, path);
    else {
      if (!previous?.files.has(path)) arrived.set(path, file);
      if (arrived.has(path) || settling.has(path)) available.set(path, file);
    }
  }
  const gone = new Map<string, Identity>();
  for (const path of active) {
    if (current.files.has(path) || blocked.has(path)) continue;
    const identity = previous ? previous.files.get(path) : saved.get(path);
    if (identity) gone.set(path, identity);
  }
  const rules = previous ? [byFolder, byName, byTime] : [byName, bySize];
  for (const [from, to] of match(gone, arrived, rules)) {
    const file = current.files.get(to);
    available.delete(to);
    if (file) paths.set(from, file.path);
  }
  const retired = identities(retiredEntries);
  for (const path of retired.keys()) {
    if (active.has(path) || current.files.has(path) || blocked.has(path)) {
      retired.delete(path);
    }
  }
  for (const [from, to] of match(retired, available, [byName])) {
    returning.set(from, to);
  }
  const returns = new Map<MediaId, string>();
  for (const entry of [...removed].reverse()) {
    const from = entry.path.toLowerCase();
    const to = returning.get(from);
    if (!to || (!entry.retired && (from !== to || retiredPaths.has(from)))) {
      continue;
    }
    returns.set(entry.item.id, to);
  }
  return {paths, returns};
}
