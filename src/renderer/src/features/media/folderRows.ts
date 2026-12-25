import type {MediaDocument} from '@core/schema/media/mediaEdit';
import {mediaParent} from '@core/schema/media/mediaPath';

const order = new Intl.Collator('ko', {numeric: true, sensitivity: 'base'});

export interface FolderRow {
  readonly path: string;
  readonly name: string;
  readonly count: number;
  readonly depth: number;
  readonly hasChildren: boolean;
}

export function folderRows(
  document: MediaDocument | null,
  expanded: ReadonlySet<string>,
): readonly FolderRow[] {
  const children = new Map<string, string[]>();
  const counts = new Map<string, number>();
  for (const path of document?.folders ?? []) {
    const parent = mediaParent(path);
    const group = children.get(parent) ?? [];
    group.push(path);
    children.set(parent, group);
  }
  for (const item of document?.value.items ?? []) {
    if (item.internal) continue;
    const parent = mediaParent(item.file);
    counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  const rows: FolderRow[] = [];
  function visit(parent: string, depth: number): void {
    for (const path of (children.get(parent) ?? []).sort(order.compare)) {
      const hasChildren = children.has(path);
      rows.push({
        path,
        name: path.slice(parent.length + (parent ? 1 : 0)),
        count: counts.get(path) ?? 0,
        depth,
        hasChildren,
      });
      if (hasChildren && expanded.has(path)) visit(path, depth + 1);
    }
  }
  visit('', 0);
  return rows;
}
