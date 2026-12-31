import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';

afterEach(cleanup);

it('returns to the selected screen when the screens workspace has no opener', () => {
  render(
    <div role="listbox" aria-label="화면">
      <button role="option" aria-selected={false}>
        First
      </button>
      <button role="option" aria-selected={true}>
        Second
      </button>
    </div>,
  );
  restoreWorkspaceFocus({tab: 'screens'});
  expect(document.activeElement).toBe(screen.getByText('Second'));
});

it.each([
  {previous: 1, added: 9, command: 'ArrowDown'},
  {previous: 9, added: 3, command: 'Delete'},
])('returns to row $added from search before $command', ({previous, added}) => {
  render(
    <>
      <div role="listbox" aria-label="예배 순서">
        {Array.from({length: 9}, (_, index) => (
          <button
            key={index}
            role="option"
            aria-selected={index + 1 === previous}
          >
            {index + 1}
          </button>
        ))}
      </div>
      <input aria-label="검색" />
    </>,
  );
  const previousFocus = screen.getByText(String(previous));
  previousFocus.focus();
  screen.getByRole('textbox').focus();
  previousFocus.setAttribute('aria-selected', 'false');
  const selected = screen.getByText(String(added));
  selected.setAttribute('aria-selected', 'true');
  restoreWorkspaceFocus({tab: 'prep', previousFocus});
  expect(document.activeElement).toBe(selected);
});

it('uses the order cursor before the tab stop updates', () => {
  render(
    <div data-service-order="" data-order-cursor="second">
      <div role="listbox" aria-label="예배 순서">
        <button role="option" data-value="first" aria-selected tabIndex={0}>
          First
        </button>
        <button role="option" data-value="second" aria-selected tabIndex={-1}>
          Active
        </button>
      </div>
    </div>,
  );
  restoreWorkspaceFocus({
    tab: 'prep',
    previousFocus: screen.getByText('First'),
  });
  expect(document.activeElement).toBe(screen.getByText('Active'));
});

it('uses the selected tab stop when the order cursor is absent', () => {
  render(
    <div role="listbox" aria-label="예배 순서">
      <button role="option" aria-selected tabIndex={-1}>
        First
      </button>
      <button role="option" aria-selected tabIndex={0}>
        Active
      </button>
    </div>,
  );
  restoreWorkspaceFocus({
    tab: 'prep',
    previousFocus: screen.getByText('First'),
  });
  expect(document.activeElement).toBe(screen.getByText('Active'));
});

it.each(['슬라이드', '라이브러리 곡'])(
  'keeps the remembered row in %s',
  label => {
    render(
      <div role="listbox" aria-label={label}>
        <button role="option" aria-selected>
          Selected
        </button>
        <button role="option">Remembered</button>
      </div>,
    );
    const previousFocus = screen.getByText('Remembered');
    restoreWorkspaceFocus({tab: 'prep', previousFocus});
    expect(document.activeElement).toBe(previousFocus);
  },
);
