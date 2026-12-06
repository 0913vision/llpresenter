import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {lyricsSlide} from '@fixtures/core/slides';
import {SlideNotesField} from '@renderer/features/slides/notes/SlideNotesField';
import type {
  SlideDeck,
  SlidesChange,
} from '@renderer/features/slides/slideDeck';

const first = lyricsSlide(1, 'First', {notes: 'First cue'});
const second = lyricsSlide(2, 'Second');
const third = lyricsSlide(3, 'Third', {notes: 'Third cue'});
const slides = [first, second, third];

function setup(chosen = [first, second]) {
  const edit = vi.fn<SlideDeck['edit']>();
  const deck: SlideDeck = {
    id: 'deck',
    source: {kind: 'song', title: 'Song'},
    item: undefined,
    slides,
    readOnly: false,
    canUndo: false,
    canRedo: false,
    edit,
    replay: vi.fn(),
  };
  render(<SlideNotesField deck={deck} chosen={chosen} />);
  const field = screen.getByRole('textbox', {name: '노트'});
  return {edit, field};
}

afterEach(cleanup);

it('shows and updates the one selected slide without editing its neighbors', () => {
  const {field, edit} = setup([first]);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error('Missing notes field');
  }
  expect(field.value).toBe('First cue');
  const notes = 'First line\nSecond line';
  fireEvent.change(field, {target: {value: notes}});
  fireEvent.blur(field);
  expect(edit).toHaveBeenCalledOnce();
  expect(edit.mock.calls[0]?.[0](slides)).toEqual([
    {...first, notes},
    second,
    third,
  ]);
});

it('shows mixed notes and commits both with one deck edit', () => {
  const {field, edit} = setup();
  expect(field.getAttribute('placeholder')).toBe('혼합');
  expect(field).toBeInstanceOf(HTMLTextAreaElement);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error('Missing notes field');
  }
  expect(field.value).toBe('');
  fireEvent.change(field, {target: {value: 'Shared cue'}});
  fireEvent.blur(field);

  expect(edit).toHaveBeenCalledOnce();
  const change: SlidesChange | undefined = edit.mock.calls[0]?.[0];
  const changed = change?.(slides);
  expect(changed).toEqual([
    {...first, notes: 'Shared cue'},
    {...second, notes: 'Shared cue'},
    third,
  ]);
  expect(changed?.[2]).toBe(third);
});

it('leaves a mixed selection alone without input and refuses oversized input', () => {
  const {field, edit} = setup();
  fireEvent.blur(field);
  fireEvent.change(field, {
    target: {value: 'x'.repeat(SLIDE_LIMITS.notes + 1)},
  });
  fireEvent.blur(field);
  expect(edit).not.toHaveBeenCalled();
});
