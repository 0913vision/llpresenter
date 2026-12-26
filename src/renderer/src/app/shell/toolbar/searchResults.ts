import type {BibleLookupRequest} from '@core/schema/bible/bibleLookup';
import {useLayoutEffect, useRef} from 'react';
import {focusEntry, listEntry} from '../../useWindowKeyboard';
import {create} from 'zustand';
import type {LibrarySearchMatch} from '@core/schema/songs/librarySearch';
import type {WorkspaceTab} from '@renderer/app/useWorkspaceTabs';

/**
 * A toolbar search shown in full: Enter in the search field with no result
 * chosen shows all its matches in the center column of the tab, as a web
 * search shows its results page.
 */
export interface ShownSearch {
  readonly query: string;
  readonly previousFocus?: HTMLElement | null;
  /** The tab whose center column shows the results. */
  readonly tab: WorkspaceTab;
  /** Opens a result as the search field opens it in that tab. */
  readonly openVerse?: (request: BibleLookupRequest, add: boolean) => void;
  readonly open: (match: LibrarySearchMatch) => void;
  /** Whether Ctrl Enter adds a result to the 예배 순서 there. */
  readonly addsToOrder: boolean;
}

const useSearchResults = create<{readonly shown: ShownSearch | null}>(() => ({
  shown: null,
}));

/** Shows a search's results in the center column of its tab. */
export function showSearchResults(shown: ShownSearch): void {
  useSearchResults.setState({shown});
}

/** Closes the results; the center column shows what it showed before. */
export function closeSearchResults(): void {
  useSearchResults.setState({shown: null});
}

/** The search shown in `tab`, if any. */
export function useShownSearch(tab: WorkspaceTab): ShownSearch | null {
  const shown = useSearchResults(view =>
    view.shown?.tab === tab ? view.shown : null,
  );
  const previous = useRef<ShownSearch | null>(null);
  useLayoutEffect(() => {
    const closed = previous.current;
    previous.current = shown;
    if (!shown && closed && !useSearchResults.getState().shown) {
      restoreSearchFocus(closed);
    }
  }, [shown]);
  return shown;
}

function restoreSearchFocus({tab, previousFocus}: ShownSearch): void {
  if (
    previousFocus?.isConnected &&
    !previousFocus.closest('[hidden], [inert]') &&
    focusEntry(previousFocus)
  ) {
    return;
  }
  const selector =
    tab === 'library'
      ? '[aria-label="라이브러리 곡"], [aria-label="라이브러리 악보"]'
      : '[aria-label="예배 순서"]';
  const list = [...document.querySelectorAll<HTMLElement>(selector)].find(
    element =>
      element.matches('[role="listbox"]') &&
      !element.closest('[hidden], [inert]'),
  );
  const row = list && listEntry(list);
  if (row && focusEntry(row)) return;
  document.querySelector<HTMLElement>('input[aria-label="검색"]')?.focus();
}
