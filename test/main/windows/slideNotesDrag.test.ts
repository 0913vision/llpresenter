import {expect, it, vi} from 'vitest';
import {NotesWindowDrag} from '@main/windows/slideNotesDrag';

function setup() {
  const highlight = vi.fn();
  const dock = vi.fn();
  const win = {
    getPosition: (): [number, number] => [100, 200],
    setPosition: vi.fn(),
  };
  const drag = new NotesWindowDrag({
    over: point => point.x >= 500,
    highlight,
    dock,
  });
  return {drag, win, highlight, dock};
}

it('ignores a click or short drag and just moves the window on an outside drop', () => {
  const {drag, win, highlight, dock} = setup();
  drag.handle(win, {phase: 'start', point: {x: 118, y: 216}});
  drag.handle(win, {phase: 'drop', point: {x: 120, y: 214}});
  expect(win.setPosition).not.toHaveBeenCalled();

  drag.handle(win, {phase: 'start', point: {x: 118, y: 216}});
  drag.handle(win, {phase: 'drop', point: {x: 218, y: 316}});
  expect(win.setPosition).toHaveBeenCalledExactlyOnceWith(200, 300);
  expect(highlight).not.toHaveBeenCalled();
  expect(dock).not.toHaveBeenCalled();
});

it('highlights the slot without docking, clears on cancel, and docks on release', () => {
  const {drag, win, highlight, dock} = setup();
  const start = {x: 118, y: 216};
  const target = {x: 510, y: 250};
  drag.handle(win, {phase: 'start', point: start});
  drag.handle(win, {phase: 'move', point: target});
  expect(win.setPosition).toHaveBeenLastCalledWith(492, 234);
  expect(highlight).toHaveBeenLastCalledWith(true);
  expect(dock).not.toHaveBeenCalled();
  drag.handle(win, {phase: 'move', point: {x: 520, y: 260}});
  expect(win.setPosition).toHaveBeenLastCalledWith(502, 244);
  drag.handle(win, {phase: 'move', point: {x: 490, y: 240}});
  expect(win.setPosition).toHaveBeenLastCalledWith(472, 224);
  expect(highlight).toHaveBeenLastCalledWith(false);
  drag.handle(win, {phase: 'move', point: target});

  drag.handle(win, {phase: 'cancel', point: target});
  expect(win.setPosition).toHaveBeenLastCalledWith(100, 200);
  drag.handle(win, {phase: 'drop', point: target});
  expect(highlight).toHaveBeenLastCalledWith(false);
  expect(dock).not.toHaveBeenCalled();

  drag.handle(win, {phase: 'start', point: start});
  drag.handle(win, {phase: 'drop', point: target});
  expect(dock).toHaveBeenCalledOnce();
  expect(win.setPosition).toHaveBeenLastCalledWith(492, 234);
});
