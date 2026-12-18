import {act, cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {Clock} from '@renderer/app/shell/Clock';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('updates precisely on the next second and releases the timer on unmount', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 1, 23, 59, 59, 750));
  const view = render(<Clock placement="toolbar" />);
  expect(screen.getByText('23:59:59')).toBeTruthy();
  await act(() => vi.advanceTimersByTime(249));
  expect(screen.queryByText('00:00:00')).toBeNull();
  await act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText('00:00:00')).toBeTruthy();
  await act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText('00:00:01')).toBeTruthy();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
