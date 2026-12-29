import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {RenameField} from '@renderer/ui/fields/RenameField';

it.each([
  ['Enter', '  새 이름  ', '새 이름'],
  ['blur', '새 이름', '새 이름'],
  ['Escape', '새 이름', null],
  ['Enter', '  ', null],
  ['blur', '', null],
] as const)('handles %s with draft %j', async (key, value, saved) => {
  const onCommit = vi.fn(() => true);
  const onClose = vi.fn();
  const shortcut = vi.fn();
  render(
    <div onKeyDown={shortcut}>
      <RenameField
        inline
        name="기존"
        label="이름"
        rename={{maxLength: 256, onCommit, onClose}}
      />
    </div>,
  );
  const field = screen.getByRole('textbox');
  fireEvent.change(field, {target: {value}});
  for (const held of ['Delete', 'ArrowDown', ' ', 'F1']) {
    fireEvent.keyDown(field, {key: held});
  }
  if (key === 'blur') fireEvent.blur(field);
  else fireEvent.keyDown(field, {key});
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(shortcut).not.toHaveBeenCalled();
  if (saved === null) expect(onCommit).not.toHaveBeenCalled();
  else expect(onCommit).toHaveBeenCalledExactlyOnceWith(saved);
});
