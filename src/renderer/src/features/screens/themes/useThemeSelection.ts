import {useLayoutEffect, useRef, useState} from 'react';
import type {ThemeElement} from '@core/schema/screens/theme';
import {useAlive} from '@renderer/ui/useAlive';

/**
 * The tab of the right pane of the theme editor: the selected element, the
 * screen, or the theme.
 */
export type ThemeTab = 'element' | 'screen' | 'theme';
/**
 * The selected elements of one scope, the open tab, the keep-ratio switch,
 * and the request to focus a field; a new `scope` clears
 * the selection.
 */
export function useThemeSelection(
  scope: string,
  visibleElements: readonly ThemeElement[],
) {
  const [selected, setSelected] = useState<{
    scope: string;
    ids: readonly string[];
  }>({scope: '', ids: []});

  const [tab, setTab] = useState<ThemeTab>('theme');

  const [keepRatio, setKeepRatio] = useState(false);

  const [focusRequest, setFocusRequest] = useState<{
    scope: string;
    id: string | null;
  } | null>(null);

  const mounted = useAlive();

  const selectionEpoch = useRef(0);

  const selectionScope = useRef('');

  useLayoutEffect(() => {
    selectionScope.current = scope;
  }, [scope]);

  const selectedIds = (selected.scope === scope ? selected.ids : []).filter(
    id => visibleElements.some(element => element.id === id),
  );

  const selectMany = (ids: readonly string[]): void => {
    setFocusRequest(null);
    selectionEpoch.current++;
    setSelected({scope, ids});
    setTab(ids.length === 0 ? 'theme' : 'element');
  };

  const select = (id: string | null): void =>
    selectMany(id === null ? [] : [id]);

  const guardSelection = (): (() => boolean) => {
    const epoch = selectionEpoch.current;
    const capturedScope = selectionScope.current;
    return () =>
      mounted.current &&
      selectionEpoch.current === epoch &&
      selectionScope.current === capturedScope;
  };

  return {
    selectedIds,
    focusRequest: focusRequest?.scope === scope ? focusRequest : null,
    keepRatio,
    setKeepRatio,

    tab,
    setTab,
    select,
    guardSelection,
    selectAll: () => {
      selectMany(visibleElements.map(element => element.id));
    },
    selectMany,
    toggleSelection: (id: string) =>
      selectMany(
        selectedIds.includes(id)
          ? selectedIds.filter(value => value !== id)
          : [...selectedIds, id],
      ),
    focus: (id: string | null) => setFocusRequest({scope, id}),
  };
}
/** What useThemeSelection returns. */
export type ThemeSelection = ReturnType<typeof useThemeSelection>;
