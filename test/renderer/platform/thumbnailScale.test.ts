import {renderHook} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {LayoutChange} from '@core/schema/app/uiState';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {
  createThumbnailScaleStore,
  seedThumbnailScale,
  showGridScale,
} from '@renderer/platform/thumbnailScale';

const setLayout = vi.fn<(change: LayoutChange) => void>();

function scaleOf(): number {
  return renderHook(() => showGridScale.use('normal')).result.current;
}

beforeEach(() => {
  setLayout.mockReset();
  window.llp = mockLlpApi({ui: {setLayout}});
  seedThumbnailScale({});
});

afterEach(() => {
  delete window.llp;
});

describe('thumbnail scale', () => {
  it('shows a dragged size in whole steps and saves nothing', () => {
    showGridScale.show('normal', 137.4);
    expect(scaleOf()).toBe(137);
    showGridScale.show('normal', 500);
    expect(scaleOf()).toBe(200);
    showGridScale.show('normal', 10);
    expect(scaleOf()).toBe(50);
    expect(setLayout).not.toHaveBeenCalled();
  });

  it('saves one finished size as a whole percentage for every window width', () => {
    showGridScale.show('normal', 137.4);
    const shown = scaleOf();
    showGridScale.save('normal', 137.4);
    expect(scaleOf()).toBe(shown);
    expect(setLayout).toHaveBeenCalledExactlyOnceWith({
      sizeClass: 'normal',
      thumbnailScalePercent: 137,
    });
  });

  it('sends a saved size only once', () => {
    showGridScale.save('normal', 120);
    showGridScale.save('normal', 120.2);
    showGridScale.save('normal', 100);
    showGridScale.save('normal', 100);
    expect(setLayout.mock.calls).toEqual([
      [{sizeClass: 'normal', thumbnailScalePercent: 120}],
      [{sizeClass: 'normal', thumbnailScalePercent: 100}],
    ]);
  });

  it('uses the normal saved scale when older size classes disagree', () => {
    seedThumbnailScale({
      layout: {
        narrow: {thumbnailScalePercent: 80},
        normal: {thumbnailScalePercent: 999},
        wide: {},
      },
    });
    expect(scaleOf()).toBe(200);
    showGridScale.save('normal', 200);
    expect(setLayout).not.toHaveBeenCalled();
  });

  it('keeps a scale saved at a different width when the normal value is missing', () => {
    seedThumbnailScale({layout: {wide: {thumbnailScalePercent: 80}}});
    expect(scaleOf()).toBe(80);
    expect(setLayout).not.toHaveBeenCalled();
  });
});

it('keeps independently created scale stores and persisted fields separate', () => {
  const show = createThumbnailScaleStore('thumbnailScalePercent');
  const details = createThumbnailScaleStore('detailsSlideScalePercent');
  const saved = {
    layout: {
      normal: {
        thumbnailScalePercent: 75,
        detailsSlideScalePercent: 135,
        editorSlideScalePercent: 180,
      },
    },
  };
  show.seed(saved);
  details.seed(saved);
  expect(renderHook(() => show.use('normal')).result.current).toBe(75);
  expect(renderHook(() => details.use('normal')).result.current).toBe(135);
  details.save('normal', 162.4, {setLayout});
  expect(setLayout).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    detailsSlideScalePercent: 162,
  });
  expect(renderHook(() => show.use('normal')).result.current).toBe(75);
  details.seed({
    layout: {
      normal: {detailsSlideScalePercent: 162},
      wide: {detailsSlideScalePercent: 200},
    },
  });
  expect(renderHook(() => details.use('normal')).result.current).toBe(162);
  expect(renderHook(() => details.use('wide')).result.current).toBe(200);
  expect(renderHook(() => details.use('narrow')).result.current).toBe(100);
});

it('persists fit by size class and measures it without writing new preferences', () => {
  const store = createThumbnailScaleStore('detailsSlideScalePercent');
  store.saveFit('normal', 4);
  store.measure('normal', 49);
  store.measure('normal', 71);
  expect(renderHook(() => store.useFit('wide')).result.current).toBe(4);
  expect(renderHook(() => store.useFitPercent('normal')).result.current).toBe(
    71,
  );
  expect(setLayout).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    detailsSlideFitColumns: 4,
  });
  store.seed({
    layout: {
      narrow: {detailsSlideFitColumns: 6},
      normal: {detailsSlideFitColumns: 4},
      wide: {detailsSlideFitColumns: null},
    },
  });
  expect(renderHook(() => store.useFit('narrow')).result.current).toBe(6);
  expect(renderHook(() => store.useFit('normal')).result.current).toBe(4);
  expect(renderHook(() => store.useFit('wide')).result.current).toBeNull();
});

it('keeps the preview when a drag replaces fit with the previous fixed percentage', () => {
  const store = createThumbnailScaleStore('detailsSlideScalePercent');
  store.seed({layout: {normal: {detailsSlideFitColumns: 5}}});
  store.show('normal', 100.4);
  expect(renderHook(() => store.useFit('normal')).result.current).toBeNull();
  expect(renderHook(() => store.use('normal')).result.current).toBe(100);
  expect(setLayout).not.toHaveBeenCalled();
  store.save('normal', 100.4);
  expect(setLayout).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    detailsSlideScalePercent: 100,
    detailsSlideFitColumns: null,
  });
});
