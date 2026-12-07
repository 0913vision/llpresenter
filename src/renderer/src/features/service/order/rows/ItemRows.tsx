import type {JSX} from 'react';
import type {RowProblem, ServiceRow} from '@core/presentation';
import {hymnLabel} from '@core/hymns';
import {isItemOfKind} from '@core/schema/services/service';
import type {Hymn} from '@core/schema/songs/hymn';
import {
  MISSING_MEDIA_TIP,
  MISSING_SONG_TIP,
  NEWER_FILE_REASON,
} from '@renderer/platform/problemReasons';
import {ListInsertLine, ListRow} from '@renderer/ui/lists/ListRow';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import {serviceRowIcon} from '../../serviceItemIcons';
import {serviceRowLabel} from './serviceRowLabel';
import type {ServiceTableParts} from '../serviceTableParts';
import {useShow} from '@renderer/session/show/showStore';
import {useMedia} from '@renderer/platform/documents/media';
import type {MediaId} from '@core/schema/common/ids';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {useOpenService} from '@renderer/session/service/openService';

const problemTips: Readonly<Record<RowProblem, string>> = {
  'missing-song': MISSING_SONG_TIP,
  'missing-media': MISSING_MEDIA_TIP,
  'unknown-kind': '아직 없는 기능',
  'newer-version': NEWER_FILE_REASON,
};

function hymnMarker(hymn: Hymn | undefined) {
  return hymn === undefined
    ? undefined
    : {text: String(hymn.number), label: hymnLabel(hymn)};
}

function hymnAffix(hymn: Hymn | undefined, variant: string | undefined) {
  if (hymn === undefined || (variant !== 'na' && variant !== 'da')) {
    return undefined;
  }
  return {
    text: `${hymn.number}장`,
    position: variant === 'na' ? ('before' as const) : ('after' as const),
  };
}

/**
 * The warning of a row: the problem main found, or a background whose file
 * this window knows is missing (spec 08, "Missing media file").
 */
export function problemTip(
  row: ServiceRow,
  missing: ReadonlySet<MediaId> | null,
): string | undefined {
  if (row.kind === 'header') return undefined;
  if (row.problem !== undefined) return problemTips[row.problem];
  return row.media?.some(id => missing?.has(id) === true) === true
    ? problemTips['missing-media']
    : undefined;
}

/** What every row of the list shows the same way. */
export interface RowContext {
  readonly navigator: boolean;
  readonly selected: ReadonlySet<string>;
  readonly liveItemId: string | null;
  readonly done: ReadonlySet<string>;
  readonly editable: boolean;
  readonly insertBefore: string | null | undefined;
  readonly workspace: ListWorkspace;
  readonly durations: Readonly<Record<string, string>>;
  readonly table: ServiceTableParts | undefined;
  /** The place of each item among all items, shown in the table. */
  readonly numbers: ReadonlyMap<string, number>;
  readonly renaming: string | null;
  readonly rename: (row: ServiceRow) => RenameContract | undefined;
}

/** The items of one group of the list. */
export function ItemRows({
  items,
  context: {
    liveItemId,
    done,
    editable,
    insertBefore,
    workspace,
    durations,
    table,
    numbers,
    renaming,
    rename,
    selected,
    navigator,
  },
}: {
  readonly items: readonly ServiceRow[];
  readonly context: RowContext;
}): JSX.Element {
  const tiles = useShow(view => view.tiles);
  const missing = useMedia(view => view.missing);
  const service = useOpenService(view => view.service);
  const variant: unknown = import.meta.env.VITE_HYMN_DRAFT;
  const hymns = new Map<string, Hymn>(
    (service?.order ?? []).flatMap(item => {
      if (!isItemOfKind(item, 'song')) return [];
      const hymn = item.slides.find(slide => slide.hymn !== undefined)?.hymn;
      return hymn === undefined ? [] : [[item.id, hymn] as const];
    }),
  );
  const countOf = (row: ServiceRow): number => tiles[row.id]?.length ?? 0;
  return (
    <>
      {items.map(row =>
        row.kind === 'header' ? null : (
          <div
            key={row.id}
            data-order-id={row.id}
            draggable={editable && workspace === 'prep'}
          >
            {insertBefore === row.id ? <ListInsertLine /> : null}
            <ListRow
              selected={selected.has(row.id)}
              value={row.id}
              title={row.title}
              wideIcon={variant === '1'}
              iconMarker={
                variant === '1' ? hymnMarker(hymns.get(row.id)) : undefined
              }
              titleAffix={hymnAffix(
                hymns.get(row.id),
                typeof variant === 'string' ? variant : undefined,
              )}
              accessibleName={
                row.title.trim() === ''
                  ? serviceRowLabel(row, numbers.get(row.id) ?? 1)
                  : undefined
              }
              rename={renaming === row.id ? rename(row) : undefined}
              // NOTE(0913vision): 진행 numbers the 예배 순서 as 준비 does.
              lead={numbers.get(row.id)}
              className={table?.rowClass}
              icon={serviceRowIcon(row, tiles[row.id])}
              live={row.id === liveItemId}
              done={done.has(row.id)}
              meta={
                workspace !== 'prep' || table !== undefined || navigator
                  ? undefined
                  : row.kind === 'media'
                    ? durations[row.id]
                    : `슬라이드 ${countOf(row)}개`
              }
              cells={table?.cellsOf(
                row,
                serviceRowLabel(row, numbers.get(row.id) ?? 1),
              )}
              warning={problemTip(row, missing)}
            />
          </div>
        ),
      )}
    </>
  );
}
