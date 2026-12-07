import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {SlideNotesPanel} from '@renderer/app/slideNotes/SlideNotesPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('starts a title drag and offers only the collapse button', () => {
  const onPointerDown = vi.fn();
  const openSlideNotes = vi.fn();
  vi.stubGlobal('llp', mockLlpApi({window: {openSlideNotes}}));
  render(
    <SlideNotesPanel
      expanded
      onToggle={vi.fn()}
      onPointerDown={onPointerDown}
    />,
  );

  expect(screen.getAllByRole('button')).toEqual([
    screen.getByRole('button', {name: '노트 접기'}),
  ]);
  const title = screen.getByText('노트', {exact: true});
  fireEvent.doubleClick(title);
  expect(openSlideNotes).not.toHaveBeenCalled();
  expect(onPointerDown).not.toHaveBeenCalled();

  fireEvent.pointerDown(title, {button: 0, pointerId: 1});
  expect(onPointerDown).toHaveBeenCalledOnce();
});
