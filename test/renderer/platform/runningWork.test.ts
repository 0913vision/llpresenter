import {afterEach, expect, it, vi} from 'vitest';
import {RunningWork} from '@renderer/platform/runningWork';
import {BUSY_MARK_DELAY} from '@renderer/ui/tiles/BusyMark';

afterEach(() => vi.useRealTimers());

it.each([
  ['signIn', 'youtubePreferences'],
  ['serviceOpen', 'servicePicker'],
  ['textImport', 'library'],
] as const)('tracks %s to completion or a failure at %s', (kind, place) => {
  vi.useFakeTimers();
  const source = new RunningWork();
  const completed = source.start(kind);
  expect(source.getSnapshot()).toEqual([]);
  vi.advanceTimersByTime(BUSY_MARK_DELAY);
  expect(source.getSnapshot()).toMatchObject([{place, failed: false}]);
  completed.done();
  expect(source.getSnapshot()).toEqual([]);
  source.start(kind).fail();
  expect(source.getSnapshot()).toMatchObject([{id: 2, place, failed: true}]);
  expect(source.acknowledge(2)).toBe(place);
  expect(source.getSnapshot()).toEqual([]);
});

it('stays quiet until the deadline and never shows an early completion', () => {
  vi.useFakeTimers();
  const source = new RunningWork();
  const changed = vi.fn();
  const unsubscribe = source.subscribe(changed);
  const short = source.start('broadcastSetup');
  const long = source.start('powerpoint');
  vi.advanceTimersByTime(BUSY_MARK_DELAY - 1);
  expect(source.getSnapshot()).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
  short.done();
  vi.advanceTimersByTime(1);
  expect(source.getSnapshot()).toMatchObject([
    {label: 'PowerPoint 가져오기 중'},
  ]);
  unsubscribe();
  long.done();
  expect(source.getSnapshot()).toEqual([]);
  expect(changed).toHaveBeenCalledTimes(1);
});

it('keeps start order and holds failures until acknowledgement', () => {
  vi.useFakeTimers();
  const source = new RunningWork();
  const first = source.start('broadcastSetup');
  const second = source.start('media');
  second.fail();
  vi.advanceTimersByTime(BUSY_MARK_DELAY);
  expect(source.getSnapshot()).toEqual([
    {id: 1, label: '방송 설정 중', place: 'youtube', failed: false},
    {
      id: 2,
      label: '미디어 가져오기를 완료하지 못했습니다.',
      place: 'media',
      failed: true,
    },
  ]);
  expect(source.acknowledge(1)).toBeUndefined();
  expect(source.acknowledge(99)).toBeUndefined();
  second.done();
  source.start('media').fail();
  expect(source.getSnapshot()).toHaveLength(2);
  expect(source.acknowledge(2)).toBe('media');
  expect(source.acknowledge(2)).toBeUndefined();
  first.done();
  first.fail();
  expect(source.getSnapshot()).toEqual([]);
});

it('counts concurrent files under their work kind and removes completed files', () => {
  vi.useFakeTimers();
  const source = new RunningWork();
  const copies = Array.from({length: 250}, () => source.start('media'));
  const firstThumbnail = source.start('thumbnail');
  const secondThumbnail = source.start('thumbnail');
  vi.advanceTimersByTime(BUSY_MARK_DELAY);
  expect(source.getSnapshot().map(entry => entry.label)).toEqual([
    '미디어 가져오기 중 (250개)',
    '썸네일 분석 중 (2개)',
  ]);
  for (const copy of copies.slice(1)) copy.done();
  firstThumbnail.done();
  expect(source.getSnapshot().map(entry => entry.label)).toEqual([
    '미디어 가져오기 중',
    '썸네일 분석 중',
  ]);
  for (const copy of copies) copy.done();
  secondThumbnail.done();
  expect(source.getSnapshot()).toEqual([]);
});
