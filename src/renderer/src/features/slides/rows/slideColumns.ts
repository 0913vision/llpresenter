import {create} from 'zustand';
import type {SlideColumns} from '@core/schema/slides/slideColumns';
import type {ThemeFile} from '@core/schema/screens/theme';
import type {UiState} from '@core/schema/app/uiState';
import {boxesOf, fillsItself, hasHymnTitleDefault} from '@core/slides';

const useColumns = create<{readonly columns: SlideColumns}>(() => ({
  columns: {},
}));

/** Takes the columns that were switched on this computer before. */
export function seedSlideColumns(state: UiState): void {
  useColumns.setState({columns: state.slideColumns ?? {}});
}

/**
 * Whether a column shows before the operator chooses: a box the operator
 * types in does; one that fills itself, such as 주소 or 미리 보여줄 내용,
 * does not.
 */
function firstState(theme: ThemeFile, box: string): boolean {
  return !fillsItself(theme, box) || hasHymnTitleDefault(theme, box);
}

/** The columns the list of slides shows for slides with a theme. */
export function shownColumns(
  theme: ThemeFile,
  columns: SlideColumns,
): readonly string[] {
  return boxesOf(theme).filter(
    box => columns[theme.id]?.[box] ?? firstState(theme, box),
  );
}

/**
 * The columns the operator showed or hid in the list of slides, by theme and
 * text box.
 */
export function useSlideColumns(): SlideColumns {
  return useColumns(view => view.columns);
}

/** The first editable column of a newly inserted slide. */
export function firstShownBox(theme: ThemeFile): string | undefined {
  return shownColumns(theme, useColumns.getState().columns)[0];
}

/** Shows or hides a column; what the theme says itself is not remembered. */
export function toggleColumn(theme: ThemeFile, box: string): void {
  const {columns} = useColumns.getState();
  const shown = columns[theme.id]?.[box] ?? firstState(theme, box);
  const {[box]: _box, ...others} = columns[theme.id] ?? {};
  const own =
    !shown === firstState(theme, box) ? others : {...others, [box]: !shown};
  const {[theme.id]: _theme, ...rest} = columns;
  const next: SlideColumns =
    Object.keys(own).length === 0 ? rest : {...rest, [theme.id]: own};
  useColumns.setState({columns: next});
  window.llp?.ui.setRememberedView({slideColumns: next});
}
