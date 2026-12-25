import type {LayoutChange, UiState} from '@core/schema/app/uiState';
import {PANEL_ROW_LIMITS, type PanelRows} from '@core/schema/app/panelRows';
import {clamp} from '@core/common/range';
import {COLUMN_RANGES} from './columns';
import {defaultColumns, type ColumnWidths} from '@renderer/ui/panels/sizeClass';
import {type SizeClass} from '@core/schema/app/appConfig';

/** Remembers the column widths that the operator set, per size class. */
export interface ColumnWidthStore {
  load(sizeClass: SizeClass): ColumnWidths | undefined;
  save(sizeClass: SizeClass, widths: ColumnWidths): void;
  loadRows?(sizeClass: SizeClass): PanelRows | undefined;
  resetNotesHeight?(sizeClass: SizeClass): void;
  saveRows?(sizeClass: SizeClass, rows: PanelRows): void;
}

function withoutNotes(rows: PanelRows | undefined): PanelRows {
  const next = {...rows};
  delete next['show.notes'];
  return next;
}

/** A column width store that keeps the widths in memory only. */
export function createMemoryColumnWidthStore(): ColumnWidthStore {
  const saved = new Map<SizeClass, ColumnWidths>();
  const rows = new Map<SizeClass, PanelRows>();
  return {
    load: sizeClass => saved.get(sizeClass),
    loadRows: sizeClass => rows.get(sizeClass),
    resetNotesHeight: sizeClass =>
      rows.set(sizeClass, withoutNotes(rows.get(sizeClass))),
    saveRows: (sizeClass, next) =>
      rows.set(sizeClass, {...rows.get(sizeClass), ...next}),
    save: (sizeClass, widths) => {
      saved.set(sizeClass, widths);
    },
  };
}

/**
 * A store that starts from the saved UI state and sends each saved width to the
 * main process. The widths go out as whole pixels inside their ranges, which is
 * all the main process accepts. A saved width outside its range, which the
 * layout shows clamped, is sent clamped too.
 *
 * @param send - Called once per save, with the widths of one size class.
 */
export function createIpcColumnWidthStore(
  initial: UiState,
  send: (change: LayoutChange) => void,
): ColumnWidthStore {
  const changed = new Map<SizeClass, ColumnWidths>();
  const rows = new Map<SizeClass, PanelRows>();
  return {
    loadRows: sizeClass =>
      rows.get(sizeClass) ?? initial.layout?.[sizeClass]?.rows,
    resetNotesHeight: sizeClass => {
      rows.set(
        sizeClass,
        withoutNotes(rows.get(sizeClass) ?? initial.layout?.[sizeClass]?.rows),
      );
      send({sizeClass, resetNotesHeight: true});
    },
    saveRows: (sizeClass, next) => {
      const rounded = Object.fromEntries(
        Object.entries(next).map(([id, height]) => [
          id,
          Math.max(
            PANEL_ROW_LIMITS.min,
            Math.min(PANEL_ROW_LIMITS.max, Math.round(height)),
          ),
        ]),
      );
      rows.set(sizeClass, {
        ...(rows.get(sizeClass) ?? initial.layout?.[sizeClass]?.rows),
        ...rounded,
      });
      send({sizeClass, rows: rounded});
    },
    load: sizeClass => {
      const known = changed.get(sizeClass);
      if (known) return known;
      const entry = initial.layout?.[sizeClass];
      if (entry?.left === undefined || entry.right === undefined) {
        return undefined;
      }
      const prepRight = entry.prepRight ?? defaultColumns[sizeClass].prepRight;
      return {left: entry.left, right: entry.right, prepRight};
    },
    save: (sizeClass, widths) => {
      const left = clamp(Math.round(widths.left), COLUMN_RANGES.left);
      const right = clamp(Math.round(widths.right), COLUMN_RANGES.right);
      const prepRight = clamp(
        Math.round(widths.prepRight),
        COLUMN_RANGES.prepRight,
      );
      changed.set(sizeClass, {left, right, prepRight});
      send({sizeClass, left, right, prepRight});
    },
  };
}
