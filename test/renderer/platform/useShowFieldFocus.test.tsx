import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {restoreShowFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {useShowFieldFocus} from '@renderer/platform/useShowFieldFocus';

vi.mock('@renderer/platform/restoreWorkspaceFocus', () => ({
  restoreShowFocus: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Fields() {
  const focus = useShowFieldFocus();
  return (
    <>
      <button>Slide</button>
      <button data-preserve-click-focus="">Add</button>
      <div onFocusCapture={focus.onFocusCapture}>
        <input aria-label="Name" />
        <input aria-label="Time" onKeyDown={focus.restore} />
      </div>
    </>
  );
}

it.each(['Slide', 'Add'])(
  'restores the workspace after entering from %s and moving between fields',
  opener => {
    render(<Fields />);
    const button = screen.getByRole('button', {name: opener});
    button.focus();
    screen.getByRole('textbox', {name: 'Name'}).focus();
    const time = screen.getByRole('textbox', {name: 'Time'});
    time.focus();
    fireEvent.keyDown(time, {key: 'Escape'});
    expect(restoreShowFocus).toHaveBeenCalledWith(
      opener === 'Slide' ? button : null,
    );
  },
);
