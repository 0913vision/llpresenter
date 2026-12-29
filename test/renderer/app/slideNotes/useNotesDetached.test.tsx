import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {NOTES_CHILD_NAME} from '@contracts/ipc/slideNotes';
import {useNotesDetached} from '@renderer/app/slideNotes/useNotesDetached';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens a single child on demand and releases it on either close order', () => {
  vi.stubGlobal('llp', mockLlpApi());
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const child = frame.contentWindow;
  if (!child) throw new Error('Missing child document');
  const close = vi.spyOn(child, 'close').mockImplementation(() => undefined);
  const open = vi.spyOn(window, 'open').mockReturnValue(child);
  try {
    const {result, unmount} = renderHook(useNotesDetached);
    expect(result.current.detached).toBe(false);
    expect(open).not.toHaveBeenCalled();
    act(() => {
      result.current.showDockTarget();
    });
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'about:blank',
      NOTES_CHILD_NAME,
    );
    expect(result.current.child).toBe(child);
    expect(result.current.showDockTarget()).toBe(false);
    act(() => {
      child.dispatchEvent(new Event('pagehide'));
    });
    expect(result.current.child).toBeNull();
    expect(result.current.detached).toBe(false);
    expect(close).not.toHaveBeenCalled();
    act(() => {
      result.current.showDockTarget();
    });
    unmount();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    frame.remove();
  }
});

it('keeps the dock in place if the child is denied', () => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const {result} = renderHook(useNotesDetached);
  expect(result.current.showDockTarget()).toBe(false);
  expect(result.current.detached).toBe(false);
});
