import {describe, expect, it} from 'vitest';
import {
  youtubePolling,
  youtubePollBackoff,
  youtubeQuotaReset,
} from '@core/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';

const NOW = Date.parse('2026-12-14T08:00:00Z');
const hidden = {
  lifecycle: 'ready',
  health: 'noData',
  transitionPending: false,
  waitingForReady: false,
  tabVisibleSince: undefined,
} as const;
const visible = {...hidden, tabVisibleSince: NOW};

describe('YouTube polling cadence', () => {
  it('stops polling a completed broadcast even with a stale wait flag', () => {
    expect(
      youtubePolling({...visible, lifecycle: 'complete', signalWaitMs: 0}),
    ).toEqual({
      interval: undefined,
      readHealth: false,
    });
  });

  it.each([hidden, visible])(
    'slows signal polling at the ten-minute boundary',
    tab => {
      expect(youtubePolling({...tab, signalWaitMs: 599999})).toEqual({
        interval: 5000,
        readHealth: true,
      });
      expect(youtubePolling({...tab, signalWaitMs: 600000})).toEqual({
        interval: 15000,
        readHealth: true,
      });
    },
  );

  it.each<YoutubeState['lifecycle']>([
    'created',
    'ready',
    'testing',
    'live',
    'testStarting',
    'liveStarting',
    undefined,
  ])(
    'suspends hidden polling for %s without an operator transition',
    lifecycle => {
      expect(youtubePolling({...hidden, lifecycle, health: 'good'})).toEqual({
        interval: undefined,
        readHealth: false,
      });
    },
  );

  it.each<YoutubeState['lifecycle']>(['created', 'ready', 'live', undefined])(
    'reads status and health every 15 seconds for visible %s',
    lifecycle => {
      expect(youtubePolling({...visible, lifecycle})).toEqual({
        interval: 15_000,
        readHealth: true,
      });
    },
  );

  it.each([hidden, visible])(
    'checks operator start and stop confirmations every five seconds',
    tab => {
      expect(
        youtubePolling({
          ...tab,
          lifecycle: 'liveStarting',
          transitionPending: true,
        }),
      ).toEqual({interval: 5000, readHealth: true});
      expect(
        youtubePolling({
          ...tab,
          lifecycle: 'complete',
          transitionPending: true,
        }),
      ).toEqual({interval: 5000, readHealth: false});
    },
  );

  it('checks for readiness after creation only while the tab is visible', () => {
    expect(
      youtubePolling({...visible, lifecycle: 'created', waitingForReady: true}),
    ).toEqual({interval: 5000, readHealth: true});
    expect(
      youtubePolling({...hidden, lifecycle: 'created', waitingForReady: true}),
    ).toEqual({interval: undefined, readHealth: false});
  });

  it('suspends polling after completion even with the tab visible', () => {
    expect(youtubePolling({...visible, lifecycle: 'complete'})).toEqual({
      interval: undefined,
      readHealth: false,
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
