import type {AppLayout} from '@core/schema/app/appConfig';
import type {LayoutChange} from '@core/schema/app/uiState';

/**
 * The layout with a change merged into its size class. A change sets only the
 * fields it carries, whichever the contract allows, so the other fields of the
 * size class, and the other size classes, stay as they are.
 */
export function withLayoutChange(
  layout: AppLayout | undefined,
  {sizeClass, rows, resetNotesHeight, ...fields}: LayoutChange,
): AppLayout {
  const current = layout ?? {};
  const previous = current[sizeClass];
  const mergedRows = {...previous?.rows, ...rows};
  if (resetNotesHeight) delete mergedRows['show.notes'];
  return {
    ...current,
    [sizeClass]: {
      ...previous,
      ...fields,
      ...(rows === undefined && !resetNotesHeight ? {} : {rows: mergedRows}),
    },
  };
}
