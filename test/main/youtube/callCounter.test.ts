import {afterEach, expect, it, vi} from 'vitest';
import {YoutubeCallCounter} from '@main/youtube/callCounter';

afterEach(() => vi.useRealTimers());

it('reports each nonempty hour once and starts new counts at the hour boundary', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T06:59:59Z'));
  const report = vi.fn();
  const counter = new YoutubeCallCounter(report);
  counter.record('liveBroadcasts.list');
  counter.record('liveBroadcasts.list');
  counter.record('liveStreams.list');
  vi.advanceTimersByTime(999);
  expect(report).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  counter.record('liveStreams.list');
  vi.advanceTimersByTime(2 * 60 * 60 * 1000);
  expect(report.mock.calls).toEqual([
    [{'liveBroadcasts.list': 2, 'liveStreams.list': 1}],
    [{'liveStreams.list': 1}],
  ]);
  counter.record('liveBroadcasts.list');
  counter.dispose();
  counter.record('liveStreams.list');
  vi.advanceTimersByTime(60 * 60 * 1000);
  expect(report).toHaveBeenCalledTimes(2);
});
