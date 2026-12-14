import {describe, expect, it} from 'vitest';
import {
  youtubePolling,
  youtubePollBackoff,
  youtubeQuotaReset,
} from '@core/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';

const NOW = Date.parse('2026-12-14T08:00:00Z');
const THREE_HOURS = 3 * 60 * 60 * 1000;
const idle = {
  lifecycle: 'ready',
  health: 'noData',
  transitionPending: false,
  waitingForReady: false,
  now: NOW,
  scheduledStartAt: undefined,
  tabVisibleSince: undefined,
} as const;

describe('YouTube polling cadence', () => {
  it.each<YoutubeState['lifecycle']>([
    'created',
    'ready',
    'complete',
    undefined,
  ])(
    'only schedules slow status reads for %s without other activity',
    lifecycle => {
      expect(youtubePolling({...idle, lifecycle})).toEqual({
        interval: 300_000,
        readHealth: false,
      });
    },
  );

  it.each<YoutubeState['lifecycle']>(['testStarting', 'liveStarting'])(
    'reads status and health every five seconds during %s',
    lifecycle => {
      expect(youtubePolling({...idle, lifecycle})).toEqual({
        interval: 5000,
        readHealth: true,
      });
    },
  );

  it.each<YoutubeState['lifecycle']>(['testing', 'live'])(
    'reads status and health every 15 seconds during steady %s',
    lifecycle => {
      expect(youtubePolling({...idle, lifecycle})).toEqual({
        interval: 15_000,
        readHealth: true,
      });
      expect(
        youtubePolling({...idle, lifecycle, transitionPending: true}),
      ).toEqual({interval: 5000, readHealth: true});
    },
  );

  it('checks a pending transition at the fast cadence even without signal data', () => {
    expect(youtubePolling({...idle, transitionPending: true})).toEqual({
      interval: 5000,
      readHealth: false,
    });
    expect(
      youtubePolling({...idle, lifecycle: 'complete', transitionPending: true}),
    ).toEqual({interval: 5000, readHealth: false});
  });

  it('reads status and health every five seconds while waiting for a new broadcast to be ready', () => {
    expect(
      youtubePolling({...idle, lifecycle: 'created', waitingForReady: true}),
    ).toEqual({interval: 5000, readHealth: true});
  });

  it.each<YoutubeState['health']>(['good', 'ok', 'bad'])(
    'reads status and health every 15 seconds for a ready broadcast with %s signal',
    health => {
      expect(youtubePolling({...idle, health})).toEqual({
        interval: 15_000,
        readHealth: true,
      });
    },
  );

  it('does not read health for a completed broadcast even with a previous signal', () => {
    expect(
      youtubePolling({...idle, lifecycle: 'complete', health: 'good'}),
    ).toEqual({interval: 300_000, readHealth: false});
  });

  it.each([-THREE_HOURS, 0, THREE_HOURS])(
    'reads status and health every 15 seconds for a visible tab with a start offset of %s ms',
    offset => {
      expect(
        youtubePolling({
          ...idle,
          tabVisibleSince: NOW,
          scheduledStartAt: NOW + offset,
        }),
      ).toEqual({interval: 15_000, readHealth: true});
    },
  );

  it('uses the idle cadence when hidden or outside the scheduled window', () => {
    expect(youtubePolling({...idle, scheduledStartAt: NOW})).toEqual({
      interval: 300_000,
      readHealth: false,
    });
    expect(
      youtubePolling({
        ...idle,
        tabVisibleSince: NOW,
        scheduledStartAt: NOW - THREE_HOURS - 1,
      }),
    ).toEqual({interval: 300_000, readHealth: false});
    expect(
      youtubePolling({
        ...idle,
        tabVisibleSince: NOW,
        scheduledStartAt: NOW + THREE_HOURS + 1000,
      }),
    ).toEqual({interval: 1000, readHealth: false});
  });

  it('limits unscheduled broadcasts to three hours after the tab opens', () => {
    const visible = {...idle, tabVisibleSince: NOW};
    expect(youtubePolling({...visible, now: NOW + THREE_HOURS})).toEqual({
      interval: 15_000,
      readHealth: true,
    });
    expect(youtubePolling({...visible, now: NOW + THREE_HOURS + 1})).toEqual({
      interval: 300_000,
      readHealth: false,
    });
    expect(youtubePolling({...visible, health: 'good'})).toEqual({
      interval: 15_000,
      readHealth: true,
    });
  });
});

it('doubles the failure delay from five seconds up to five minutes', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 80].map(youtubePollBackoff)).toEqual([
    5000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000,
  ]);
});

it.each([
  ['2026-12-14T07:59:59Z', '2026-12-14T08:00:00Z'],
  ['2026-07-14T06:59:59Z', '2026-07-14T07:00:00Z'],
  ['2026-03-08T08:00:00Z', '2026-03-09T07:00:00Z'],
  ['2026-11-01T07:00:00Z', '2026-11-02T08:00:00Z'],
])('finds the next Pacific midnight after %s', (now, reset) => {
  expect(youtubeQuotaReset(Date.parse(now))).toBe(Date.parse(reset));
});
