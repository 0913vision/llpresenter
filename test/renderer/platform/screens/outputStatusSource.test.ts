import {expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {followOutputStatuses} from '@renderer/platform/screens/outputStatusSource';

it('shares one read and releases the feed after the last view leaves', async () => {
  const stop = vi.fn();
  const output = mockLlpApi({
    output: {
      getStatus: vi.fn().mockResolvedValue({}),
      subscribeStatus: vi.fn(() => stop),
    },
  }).output;
  const first = followOutputStatuses(output, {apply: vi.fn(), failed: vi.fn()});
  await Promise.resolve();
  const apply = vi.fn();
  const second = followOutputStatuses(output, {apply, failed: vi.fn()});
  expect(apply).toHaveBeenCalledWith({});
  expect(output.getStatus).toHaveBeenCalledOnce();
  expect(output.subscribeStatus).toHaveBeenCalledOnce();
  first();
  expect(stop).not.toHaveBeenCalled();
  second();
  expect(stop).toHaveBeenCalledOnce();
});
