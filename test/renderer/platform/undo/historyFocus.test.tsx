import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {useRef, useState, type JSX} from 'react';
import {afterEach, expect, it} from 'vitest';
import {
  useHistoryRows,
  useHistoryFocus,
} from '@renderer/platform/undo/listHistory';
import {
  undoTimeline,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';

afterEach(cleanup);

function List({
  owner,
  ids,
}: {
  readonly owner: UndoOwner;
  readonly ids: readonly string[];
}): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [selected, select] = useState('other');
  const focus = useHistoryFocus(root);
  useHistoryRows(owner, {
    rows: ids.map(id => ({id})),
    selected,
    select,
    root,
    restoreFocus: id => {
      select(id);
      focus(id);
    },
  });
  return (
    <div ref={root}>
      {ids.map(id => (
        <button
          key={id}
          role="option"
          data-value={id}
          aria-selected={id === selected}
          onClick={() => select(id)}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

it('keeps the last restored choice after two quick undo presses', async () => {
  const owner: UndoOwner = {replay: async () => true};
  const view = render(<List owner={owner} ids={['other']} />);
  try {
    for (const focus of ['last', 'first']) {
      undoTimeline.record(owner, undefined, {before: {ids: [focus], focus}});
    }
    const press = () => {
      fireEvent.keyDown(document.body, {key: 'z', ctrlKey: true});
      return undoTimeline.replay('undo', () => undefined);
    };
    await act(async () => {
      await Promise.all([press(), press()]);
    });
    view.rerender(<List owner={owner} ids={['other', 'first', 'last']} />);
    const last = screen.getByRole('option', {selected: true});
    expect(last.textContent).toBe('last');
    expect(document.activeElement).toBe(last);
  } finally {
    undoTimeline.forget(owner);
  }
});

it('finishes the replay without moving selection when a key intervenes before the reply', async () => {
  const owner: UndoOwner = {replay: async () => true};
  render(<List owner={owner} ids={['other', 'restored']} />);
  try {
    const other = screen.getByRole('option', {name: 'other'});
    other.focus();
    undoTimeline.record(owner, undefined, {
      before: {ids: ['restored'], focus: 'restored'},
    });
    await act(async () => {
      const replay = undoTimeline.replay('undo', () => undefined);
      fireEvent.keyDown(other, {key: 'Delete'});
      expect(await replay).toBe(true);
    });
    expect(screen.getByRole('option', {selected: true})).toBe(other);
    expect(document.activeElement).toBe(other);
  } finally {
    undoTimeline.forget(owner);
  }
});

it.each([{key: 'z', shiftKey: true}, {key: 'y'}])(
  'keeps pending focus for a redo shortcut',
  async key => {
    const owner: UndoOwner = {replay: async () => true};
    const view = render(<List owner={owner} ids={['other']} />);
    try {
      undoTimeline.record(owner, undefined, {
        before: {ids: ['restored'], focus: 'restored'},
      });
      await act(async () => {
        await undoTimeline.replay('undo', () => undefined);
      });
      fireEvent.keyDown(document.body, {...key, ctrlKey: true});
      view.rerender(<List owner={owner} ids={['other', 'restored']} />);
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: 'restored'}),
      );
    } finally {
      undoTimeline.forget(owner);
    }
  },
);
