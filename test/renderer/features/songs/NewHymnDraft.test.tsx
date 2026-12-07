import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {
  NewHymnDraft,
  requestNewHymn,
} from '@renderer/features/songs/NewHymnDraft';

afterEach(cleanup);

it('shows the hymnal title for a valid number and refuses an invalid number', () => {
  render(<NewHymnDraft />);
  act(() => requestNewHymn());
  const number = screen.getByRole('textbox', {name: '장 번호'});
  const create = screen.getByRole('button', {name: '만들기'});
  expect(create.getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(number, {target: {value: '91'}});
  expect(screen.getByText('슬픈 마음 있는 사람')).toBeTruthy();
  expect(create.getAttribute('aria-disabled')).toBeNull();
  fireEvent.change(number, {target: {value: '999'}});
  expect(create.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('alert').textContent).toBe('없는 장 번호입니다.');
  fireEvent.click(screen.getByRole('button', {name: '취소'}));
});
