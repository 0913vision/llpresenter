import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {SlideNotesPanel} from '@renderer/app/slideNotes/SlideNotesPanel';
import {useDockedNotesTitleDrag} from '@renderer/app/slideNotes/notesTitleDrag';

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

const showDockTarget = vi.fn();

function DockedNotes() {
  const drag = useDockedNotesTitleDrag(showDockTarget);
  return <SlideNotesPanel expanded onToggle={vi.fn()} {...drag} />;
}

it('starts a tear-off from header padding only after movement and leaves the collapse control alone', () => {
  const beginSlideNotesTearOff = vi.fn();
  const dragSlideNotes = vi.fn();
  vi.stubGlobal(
    'llp',
    mockLlpApi({window: {beginSlideNotesTearOff, dragSlideNotes}}),
  );
  render(<DockedNotes />);
  const header = document.querySelector('[data-notes-drag-title="docked"]');
  if (!(header instanceof HTMLElement)) throw new Error('Missing notes header');
  header.setPointerCapture = vi.fn();
  header.hasPointerCapture = () => false;
  const capture = vi.fn();
  const ownCapture = Object.getOwnPropertyDescriptor(
    document.body,
    'setPointerCapture',
  );
  Object.defineProperty(document.body, 'setPointerCapture', {
    value: capture,
    configurable: true,
  });
  document.body.hasPointerCapture = () => false;
  const down = (target: Element): void => {
    const event = createEvent.pointerDown(target, {
      button: 0,
      pointerId: 1,
      screenX: 20,
      screenY: 10,
    });
    fireEvent(target, event);
  };
  try {
    down(screen.getByRole('button', {name: '노트 접기'}));
    expect(header.setPointerCapture).not.toHaveBeenCalled();
    down(header);
    fireEvent.pointerUp(window, {pointerId: 1, screenX: 20, screenY: 10});
    expect(beginSlideNotesTearOff).toHaveBeenCalledOnce();
    expect(dragSlideNotes).toHaveBeenLastCalledWith({
      phase: 'drop',
      point: {x: 20, y: 10},
    });
    expect(capture).not.toHaveBeenCalled();
    beginSlideNotesTearOff.mockClear();

    down(header);
    fireEvent.pointerMove(window, {
      pointerId: 1,
      screenX: 23,
      screenY: 10,
      buttons: 1,
    });
    expect(capture).not.toHaveBeenCalled();
    fireEvent.pointerMove(window, {
      pointerId: 1,
      screenX: 24,
      screenY: 10,
      buttons: 1,
    });
    expect(beginSlideNotesTearOff).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith(1);
    expect(showDockTarget).toHaveBeenCalledOnce();
    expect(dragSlideNotes).toHaveBeenLastCalledWith({
      phase: 'move',
      point: {x: 24, y: 10},
    });
    fireEvent.pointerUp(window, {pointerId: 1, screenX: 40, screenY: 10});
  } finally {
    if (ownCapture === undefined) {
      Reflect.deleteProperty(document.body, 'setPointerCapture');
    } else {
      Object.defineProperty(document.body, 'setPointerCapture', ownCapture);
    }
    Reflect.deleteProperty(document.body, 'hasPointerCapture');
  }
});
