import {mkdir, open, readdir, realpath, stat} from 'node:fs/promises';
import {isAbsolute, join, relative, sep} from 'node:path';
import {uniqueManifests} from '@core/plugins';
import {
  MAX_MANIFEST_BYTES,
  MAX_PLUGINS,
  parsePluginManifest,
  type PluginManifest,
} from '@core/schema/plugins/manifest';

/**
 * One folder found in the plugins folder: its manifest and entry file when both
 * read, or the reason it can't start.
 */
export interface PluginFolder {
  readonly name: string;
  readonly folder?: string;
  readonly manifest?: PluginManifest;
  readonly main?: string;
  readonly reason?: string;
}

const BAD_MANIFEST = '플러그인 정보를 읽을 수 없습니다.';
const BAD_ENTRY = '플러그인 실행 파일을 읽을 수 없습니다.';

/** Finds plugin folders, including invalid entries that Preferences must show. */
export async function scanPlugins(root: string): Promise<PluginFolder[]> {
  await mkdir(root, {recursive: true});
  const parent = await realpath(root);
  const names = (await readdir(parent, {withFileTypes: true}))
    .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
    .map(entry => entry.name)
    .sort()
    .slice(0, MAX_PLUGINS);
  const entries = [];
  for (const name of names) entries.push(await readFolder(parent, name));
  const duplicates = uniqueManifests(entries);
  return entries.map(entry =>
    duplicates.has(entry)
      ? {
          ...entry,
          reason:
            '플러그인을 불러오지 못했습니다. 같은 ID의 플러그인이 이미 있습니다.',
        }
      : entry,
  );
}

async function readFolder(root: string, name: string): Promise<PluginFolder> {
  let folder: string;
  let manifest: PluginManifest;
  try {
    folder = await containedPath(root, name);
    const file = await containedPath(folder, 'manifest.json');
    await using handle = await open(file, 'r');
    const details = await handle.stat();
    if (!details.isFile() || details.size > MAX_MANIFEST_BYTES) {
      return {name, reason: BAD_MANIFEST};
    }
    const bytes = Buffer.alloc(MAX_MANIFEST_BYTES + 1);
    const {bytesRead} = await handle.read(bytes);
    if (bytesRead > MAX_MANIFEST_BYTES) return {name, reason: BAD_MANIFEST};
    const contents: unknown = JSON.parse(bytes.toString('utf8', 0, bytesRead));
    const parsed = parsePluginManifest(contents);
    if (!parsed.ok) {
      return {
        name,
        reason:
          parsed.error.field === 'api'
            ? '플러그인을 불러오지 못했습니다. 이 앱에서 지원하지 않는 플러그인 API 버전입니다.'
            : BAD_MANIFEST,
      };
    }
    manifest = parsed.value;
  } catch {
    return {name, reason: BAD_MANIFEST};
  }
  let main: string;
  try {
    main = await containedPath(folder, ...manifest.main.split(/[\\/]/));
    if (!(await stat(main)).isFile()) {
      return {name, manifest, reason: BAD_ENTRY};
    }
  } catch {
    return {name, manifest, reason: BAD_ENTRY};
  }
  if (manifest.ui && !(await hasPage(folder, manifest.ui.page))) {
    return {name, manifest, reason: '플러그인 조작 창을 읽을 수 없습니다.'};
  }
  return {name, manifest, main, folder};
}

async function hasPage(folder: string, page: string): Promise<boolean> {
  try {
    const file = await containedPath(folder, ...page.split('/'));
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Resolves an existing descendant, refusing links that leave its root. */
export async function containedPath(
  root: string,
  ...parts: string[]
): Promise<string> {
  const file = await realpath(join(root, ...parts));
  const local = relative(root, file);
  if (
    !local ||
    local === '..' ||
    local.startsWith(`..${sep}`) ||
    isAbsolute(local)
  ) {
    throw new Error('Plugin path leaves its folder');
  }
  return file;
}
