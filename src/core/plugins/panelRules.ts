import {
  parsePanelRow,
  type KeptValues,
  type PluginAction,
  type PluginPatch,
  type PluginRow,
  type PluginValue,
} from '@core/schema/plugins/panel';

/** Applies the allowed properties atomically and rechecks dependent properties. */
export function applyPanelPatch(
  row: PluginRow,
  patch: PluginPatch,
): PluginRow | undefined {
  const {disabled, note, ...properties} = {...row, ...patch};
  const next = {
    ...properties,
    ...(disabled == null ? {} : {disabled}),
    ...(note == null ? {} : {note}),
  };
  if (
    Object.keys(patch).some(
      key => key !== 'disabled' && key !== 'note' && !Object.hasOwn(row, key),
    )
  ) {
    return undefined;
  }
  const result = parsePanelRow(next);
  return result.ok ? result.value : undefined;
}

/** Checks values against the currently displayed field. */
export function acceptsAction(row: PluginRow, action: PluginAction): boolean {
  if (row.id !== action.id || row.disabled !== undefined) return false;
  return acceptsValue(row, action.value);
}

function acceptsValue(row: PluginRow, value: PluginValue | undefined): boolean {
  switch (row.kind) {
    case 'heading':
    case 'value':
      return false;
    case 'button':
      return value === undefined;
    case 'text':
    case 'secret':
      return typeof value === 'string';
    case 'toggle':
      return typeof value === 'boolean';
    case 'choice':
      return row.options.some(option => option.value === value);
    case 'number':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (row.min === undefined || value >= row.min) &&
        (row.max === undefined || value <= row.max)
      );
  }
}

/** Restores compatible values only to rows that declare keep. */
export function restoreKept(rows: PluginRow[], kept: KeptValues): PluginRow[] {
  return rows.map(row => {
    if (!('keep' in row) || !row.keep || row.kind === 'secret') return row;
    const value = kept[row.id];
    if (value === undefined || !acceptsValue(row, value)) return row;
    return applyPanelPatch(row, {value}) ?? row;
  });
}
