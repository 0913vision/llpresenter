import type {PluginManifest} from '@core/schema/plugins/manifest';

/** Finds duplicate IDs in folder order. The first valid manifest owns its ID. */
export function uniqueManifests<T extends {manifest?: PluginManifest}>(
  entries: readonly T[],
): Set<T> {
  const seen = new Set<string>();
  const duplicates = new Set<T>();
  for (const entry of entries) {
    const id = entry.manifest?.id;
    if (id === undefined) continue;
    if (seen.has(id)) duplicates.add(entry);
    seen.add(id);
  }
  return duplicates;
}
