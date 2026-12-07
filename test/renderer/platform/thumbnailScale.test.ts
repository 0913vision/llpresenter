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
  return renderHook(() => showGridScale.use()).result.current;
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
    showGridScale.show(137.4);
    expect(scaleOf()).toBe(137);
    showGridScale.show(500);
    expect(scaleOf()).toBe(200);
    showGridScale.show(10);
    expect(scaleOf()).toBe(50);
    expect(setLayout).not.toHaveBeenCalled();
  });

  it('saves one finished size as a whole percentage for every window width', () => {
    showGridScale.show(137.4);
    const shown = scaleOf();
    showGridScale.save(137.4);
    expect(scaleOf()).toBe(shown);
    expect(setLayout).toHaveBeenCalledExactlyOnceWith({
      sizeClass: 'normal',
      thumbnailScalePercent: 137,
    });
  });

  it('sends a saved size only once', () => {
    showGridScale.save(120);
    showGridScale.save(120.2);
    showGridScale.save(100);
    showGridScale.save(100);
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
    showGridScale.save(200);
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
  expect(renderHook(() => show.use()).result.current).toBe(75);
  expect(renderHook(() => details.use()).result.current).toBe(135);
  details.save(162.4, {setLayout});
  expect(setLayout).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    detailsSlideScalePercent: 162,
  });
  expect(renderHook(() => show.use()).result.current).toBe(75);
  details.seed({
    layout: {
      normal: {detailsSlideScalePercent: 162},
      wide: {detailsSlideScalePercent: 200},
    },
  });
  expect(renderHook(() => details.use()).result.current).toBe(162);
});
