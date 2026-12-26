import {act, cleanup, render, renderHook, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {
  closeSearchResults,
  showSearchResults,
  useShownSearch,
} from '@renderer/app/shell/toolbar/searchResults';

afterEach(cleanup);

it.each([true, false])(
  'returns focus to the prior control when present (%s), otherwise the selected order row',
  present => {
    render(
      <>
        {present && <button>Previous</button>}
        <div role="listbox" aria-label="예배 순서">
          <button role="option" aria-selected="false">
            First
          </button>
          <button role="option" aria-selected="true">
            Selected
          </button>
        </div>
      </>,
    );
    const previousFocus =
      screen.queryByText('Previous') ?? document.createElement('button');
    renderHook(() => useShownSearch('prep'));
    act(() =>
      showSearchResults({
        query: '노래',
        tab: 'prep',
        open: vi.fn(),
        addsToOrder: true,
        previousFocus,
      }),
    );
    act(closeSearchResults);
    expect(document.activeElement).toBe(
      present ? previousFocus : screen.getByText('Selected'),
    );
  },
);
