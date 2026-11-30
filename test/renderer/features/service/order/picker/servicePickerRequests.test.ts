import {expect, it, vi} from 'vitest';
import {
  onServicePickerRequest,
  requestServicePicker,
  takePendingServicePicker,
} from '@renderer/features/service/order/picker/servicePickerRequests';

it('lets the first 예배 title on screen open its picker', () => {
  const hidden = vi.fn(() => false);
  const shown = vi.fn(() => true);
  const stopHidden = onServicePickerRequest(hidden);
  const stopShown = onServicePickerRequest(shown);
  const showTitle = vi.fn();
  requestServicePicker(showTitle);
  expect(hidden).toHaveBeenCalledOnce();
  expect(shown).toHaveBeenCalledOnce();
  expect(showTitle).not.toHaveBeenCalled();
  expect(takePendingServicePicker()).toBe(false);
  stopHidden();
  stopShown();
});

it('brings a workspace with a title when none is on screen, and waits for it once', () => {
  const stop = onServicePickerRequest(() => false);
  const showTitle = vi.fn();
  requestServicePicker(showTitle);
  expect(showTitle).toHaveBeenCalledOnce();
  expect(takePendingServicePicker()).toBe(true);
  expect(takePendingServicePicker()).toBe(false);
  stop();
});

it('does nothing and waits for nothing without a way to show a title', () => {
  requestServicePicker();
  expect(takePendingServicePicker()).toBe(false);
});
