import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {act, cleanup, render, renderHook, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {
  closeSearchResults,
  showSearchResults,
  useShownSearch,
} from '@renderer/app/shell/toolbar/searchResults';

afterEach(cleanup);

it.each(['hidden', 'inert'])(
  'skips a prior control inside a %s frame',
  attribute => {
    render(
      <>
        <div>
          <button>Previous</button>
        </div>
        <div role="listbox" aria-label="예배 순서">
          <button role="option" aria-selected>
            Chosen
          </button>
        </div>
      </>,
    );
    const previousFocus = screen.getByText('Previous');
    previousFocus.parentElement?.setAttribute(attribute, '');
    restoreWorkspaceFocus({tab: 'show', previousFocus});
    expect(document.activeElement).toBe(screen.getByText('Chosen'));
  },
);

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
