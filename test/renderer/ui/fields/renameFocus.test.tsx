import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {useState, type ReactNode} from 'react';
import {expect, it} from 'vitest';
import {RenameField} from '@renderer/ui/fields/RenameField';
import {MediaTile} from '@renderer/ui/tiles/MediaTile';
import {MacroRow, MacroTile} from '@renderer/ui/tiles/MacroTile';
import {ListActionRow} from '@renderer/ui/lists/ListRow';

function RenameOwner({
  kind,
}: {
  readonly kind: 'graphic' | 'media' | 'macro' | 'macro row' | 'quick';
}) {
  const [editing, setEditing] = useState(false);
  const [removed, setRemoved] = useState(false);
  const editor = editing ? (
    <RenameField
      inline
      name="Name"
      label="Name"
      rename={{
        maxLength: 100,
        onCommit: () => true,
        onClose: () => setEditing(false),
      }}
    />
  ) : undefined;
  let item: ReactNode;
  if (kind === 'graphic' || kind === 'media') {
    item = <MediaTile name="Name" nameEditor={editor} />;
  } else if (kind === 'macro') {
    item = (
      <MacroTile name="Name" icon="star" color="teal" nameEditor={editor} />
    );
  } else if (kind === 'macro row') {
    item = (
      <MacroRow
        name="Name"
        icon="star"
        color="teal"
        actionCount={0}
        nameEditor={editor}
      />
    );
  } else {
    item = (
      <ListActionRow
        title="Name"
        nameEditor={editor}
        onPress={() => undefined}
      />
    );
  }
  return (
    <>
      <div
        role="listbox"
        aria-label="Items"
        onDoubleClick={() => setEditing(true)}
      >
        {removed ? null : item}
      </div>
      <button onClick={() => setRemoved(true)}>Remove</button>
      <button>Elsewhere</button>
    </>
  );
}

it.each(['graphic', 'media', 'macro', 'macro row', 'quick'] as const)(
  'returns focus to the replaced %s after Enter and Escape',
  async kind => {
    render(<RenameOwner kind={kind} />);
    for (const key of ['Enter', 'Escape']) {
      const owner =
        kind === 'quick'
          ? screen.getByRole('button', {name: 'Name'})
          : screen.getByRole('option', {name: 'Name'});
      owner.focus();
      fireEvent.doubleClick(owner);
      const input = screen.getByRole('textbox');
      if (key === 'Enter') {
        fireEvent.change(input, {target: {value: 'Changed'}});
      }
      fireEvent.keyDown(input, {key});
      await waitFor(() =>
        expect(document.activeElement).toBe(
          kind === 'quick'
            ? screen.getByRole('button', {name: 'Name'})
            : screen.getByRole('option', {name: 'Name'}),
        ),
      );
    }
  },
);

it('returns focus after a keyboard blur and keeps a mouse click focus', async () => {
  render(<RenameOwner kind="graphic" />);
  const owner = screen.getByRole('option', {name: 'Name'});
  owner.focus();
  fireEvent.doubleClick(owner);
  const input = screen.getByRole('textbox');
  const elsewhere = screen.getByRole('button', {name: 'Elsewhere'});
  fireEvent.keyDown(input, {key: 'Tab'});
  elsewhere.focus();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('option', {name: 'Name'}),
    ),
  );
  fireEvent.doubleClick(screen.getByRole('option', {name: 'Name'}));
  fireEvent.pointerDown(elsewhere);
  elsewhere.focus();
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(document.activeElement).toBe(elsewhere);
});

it('returns focus to the list when the edited item disappears', async () => {
  function RemovedOwner() {
    const [open, setOpen] = useState(true);
    return (
      <div role="listbox" aria-label="Items">
        {open ? (
          <MediaTile
            name="Name"
            nameEditor={
              <RenameField
                inline
                name="Name"
                label="Name"
                rename={{
                  maxLength: 100,
                  onCommit: () => true,
                  onClose: () => setOpen(false),
                }}
              />
            }
          />
        ) : null}
      </div>
    );
  }
  render(<RemovedOwner />);
  fireEvent.keyDown(screen.getByRole('textbox'), {key: 'Escape'});
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('listbox', {name: 'Items'}),
    ),
  );
});

it('does not steal a mouse click while a keyboard save is pending', async () => {
  let finish: (saved: boolean) => void = () => {};
  function PendingOwner() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <div role="listbox" aria-label="Items">
          <MediaTile
            name="Name"
            nameEditor={
              open ? (
                <RenameField
                  inline
                  name="Name"
                  label="Name"
                  rename={{
                    maxLength: 100,
                    onCommit: () =>
                      new Promise<boolean>(resolve => {
                        finish = resolve;
                      }),
                    onClose: () => setOpen(false),
                  }}
                />
              ) : undefined
            }
          />
        </div>
        <button>Elsewhere</button>
      </>
    );
  }
  render(<PendingOwner />);
  const field = screen.getByRole('textbox');
  fireEvent.change(field, {target: {value: 'Changed'}});
  fireEvent.keyDown(field, {key: 'Enter'});
  const other = screen.getByRole('button', {name: 'Elsewhere'});
  fireEvent.pointerDown(other);
  other.focus();
  finish(true);
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(document.activeElement).toBe(other);
});
