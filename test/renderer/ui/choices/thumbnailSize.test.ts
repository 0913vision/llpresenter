import {describe, expect, it} from 'vitest';
import {
  clampThumbnailScale,
  commitThumbnailScale,
  DEFAULT_THUMBNAIL_SCALE_PERCENT,
  thumbnailWidth,
} from '@renderer/ui/choices/thumbnailSize';

describe('thumbnail scale', () => {
  it('keeps fractional previews and rounds only committed percentages', () => {
    expect(clampThumbnailScale(123.45)).toBe(123.45);
    expect(commitThumbnailScale(123.45)).toBe(123);
    expect(commitThumbnailScale(123.6)).toBe(124);
  });

  it('clamps the spec-13 range and uses the default for non-finite values', () => {
    expect(clampThumbnailScale(0)).toBe(50);
    expect(clampThumbnailScale(500)).toBe(200);
    expect(clampThumbnailScale(NaN)).toBe(DEFAULT_THUMBNAIL_SCALE_PERCENT);
    expect(clampThumbnailScale(Infinity)).toBe(100);
  });
});

describe('thumbnailWidth', () => {
  it('scales a 240 px baseline continuously', () => {
    expect(thumbnailWidth(100)).toBe(240);
    expect(thumbnailWidth(100.01) - thumbnailWidth(99.99)).toBeCloseTo(0.048);
    expect(thumbnailWidth(150)).toBe(360);
  });

  it('clamps the width and falls back for a non-finite scale', () => {
    expect(thumbnailWidth(0)).toBe(120);
    expect(thumbnailWidth(500)).toBe(480);
    expect(thumbnailWidth(NaN)).toBe(240);
  });
});
