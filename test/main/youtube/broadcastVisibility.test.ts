import {EventEmitter} from 'node:events';
import {expect, it, vi} from 'vitest';
import {watchBroadcastVisibility} from '@main/youtube/broadcastVisibility';

function mockWindow() {
  return Object.assign(new EventEmitter(), {
    isVisible: vi.fn<() => boolean>().mockReturnValue(false),
    isMinimized: vi.fn<() => boolean>().mockReturnValue(false),
  });
}

it('reports the native visibility of the window while the tab is selected', () => {
  const window = mockWindow();
  const report = vi.fn();
  const stop = watchBroadcastVisibility(window, new EventEmitter(), report);
  expect(report).toHaveBeenLastCalledWith(false);

  window.isVisible.mockReturnValue(true);
  window.emit('show');
  expect(report).toHaveBeenLastCalledWith(true);
  window.isMinimized.mockReturnValue(true);
  window.emit('minimize');
  expect(report).toHaveBeenLastCalledWith(false);
  window.isMinimized.mockReturnValue(false);
  window.emit('restore');
  expect(report).toHaveBeenLastCalledWith(true);
  window.isVisible.mockReturnValue(false);
  window.emit('hide');
  expect(report).toHaveBeenLastCalledWith(false);

  stop();
  report.mockClear();
  window.isVisible.mockReturnValue(true);
  window.emit('show');
  expect(report).not.toHaveBeenCalled();
});

it.each(['closed', 'did-start-loading', 'render-process-gone'])(
  'clears tab visibility and releases listeners on %s',
  event => {
    const window = mockWindow();
    window.isVisible.mockReturnValue(true);
    const contents = new EventEmitter();
    const report = vi.fn();
    const stop = watchBroadcastVisibility(window, contents, report);
    (event === 'closed' ? window : contents).emit(event);
    stop();
    expect(report.mock.calls).toEqual([[true], [false]]);
    expect(window.eventNames()).toEqual([]);
    expect(contents.eventNames()).toEqual([]);
  },
);
