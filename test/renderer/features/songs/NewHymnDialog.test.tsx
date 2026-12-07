import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {expect, it, vi} from 'vitest';
import {NewHymnDialog} from '@renderer/features/songs/NewHymnDialog';

it('previews the hymnal title and creates the selected chapter with Enter', () => {
  const create = vi.fn();
  render(<NewHymnDialog onCancel={vi.fn()} onCreate={create} />);
  const field = screen.getByRole('textbox', {name: '장 번호'});
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, {target: {value: '91'}});
  expect(screen.getByText('슬픈 마음 있는 사람')).toBeTruthy();
  fireEvent.keyDown(field, {key: 'Enter'});
  expect(create).toHaveBeenCalledExactlyOnceWith({hymnal: 'new', number: 91});
});

it('validates the chapter against the selected hymnal', async () => {
  const create = vi.fn();
  render(<NewHymnDialog onCancel={vi.fn()} onCreate={create} />);
  const field = screen.getByRole('textbox', {name: '장 번호'});
  const button = screen.getByRole('button', {name: '만들기'});
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(field, {target: {value: '645'}});
  expect(button.getAttribute('aria-disabled')).toBeNull();
  await userEvent.click(screen.getByRole('radio', {name: '통일찬송가'}));
  expect(screen.getByRole('alert').textContent).toBe('없는 장 번호입니다.');
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.keyDown(field, {key: 'Enter'});
  expect(create).not.toHaveBeenCalled();
  fireEvent.change(field, {target: {value: '6'}});
  expect(screen.getByText('찬양 성부 성자 성령')).toBeTruthy();
  await userEvent.click(button);
  expect(create).toHaveBeenCalledExactlyOnceWith({
    hymnal: 'unified',
    number: 6,
  });
});
