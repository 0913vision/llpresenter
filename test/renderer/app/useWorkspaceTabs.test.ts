import {act, renderHook} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {useWorkspaceTabs} from '@renderer/app/useWorkspaceTabs';

it('switches to the library without opening a song', () => {
  const switchTo = vi.fn();
  const {result} = renderHook(() =>
    useWorkspaceTabs({workspace: 'show', switchTo}),
  );
  act(() => result.current.onTab('library'));
  expect(switchTo).toHaveBeenCalledExactlyOnceWith('library');
});

it('does not switch when the current tab is pressed', () => {
  const switchTo = vi.fn();
  const {result} = renderHook(() =>
    useWorkspaceTabs({workspace: 'library', switchTo}),
  );
  expect(result.current.tab).toBe('library');
  act(() => result.current.onTab('library'));
  expect(switchTo).not.toHaveBeenCalled();
});
