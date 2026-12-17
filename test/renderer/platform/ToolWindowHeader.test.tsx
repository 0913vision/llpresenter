import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {ToolWindowHeader} from '@renderer/platform/ToolWindowHeader';
import {iconUrl} from '@renderer/ui/iconAssets';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('restores the accessible pin state and toggles it on click release', async () => {
  const setToolAlwaysOnTop = vi.fn();
  vi.stubGlobal(
    'llp',
    mockLlpApi({
      window: {toolAlwaysOnTop: async () => true, setToolAlwaysOnTop},
    }),
  );
  render(<ToolWindowHeader title="Tool" closeLabel="닫기" onClose={vi.fn()} />);
  const pin = screen.getByRole('button', {name: '항상 위'});
  await waitFor(() => expect(pin.getAttribute('aria-pressed')).toBe('true'));
  expect(pin.querySelector('span')?.style.maskImage).toBe(
    `url("${iconUrl('push-pin-fill')}")`,
  );
  expect(screen.getAllByRole('button')).toEqual([
    pin,
    screen.getByRole('button', {name: '닫기'}),
  ]);
  expect(fireEvent.mouseDown(pin)).toBe(false);
  expect(setToolAlwaysOnTop).not.toHaveBeenCalled();
  fireEvent.click(pin);
  expect(setToolAlwaysOnTop).toHaveBeenCalledExactlyOnceWith(false);
  expect(pin.getAttribute('aria-pressed')).toBe('false');
  expect(pin.querySelector('span')?.style.maskImage).toBe(
    `url("${iconUrl('push-pin')}")`,
  );
});
