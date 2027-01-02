import {describe, expect, it} from 'vitest';
import {previewLayout} from '@renderer/ui/previews/previewLayout';

const widescreen = 16 / 9;
const others = [widescreen, widescreen];

describe('preview layout', () => {
  it('uses the full 450 by 200 body for three whole pictures and captions', () => {
    const result = previewLayout(
      {width: 450, height: 200},
      {largeAspect: widescreen, smallAspects: others},
    );
    const {
      largeWidth,
      largeHeight,
      largeCaption,
      smallHeight,
      smallCaption,
      gap,
      tileWidth,
    } = result;
    expect(largeWidth).toBeGreaterThan(tileWidth);
    expect(tileWidth).toBeGreaterThanOrEqual(96);
    expect(largeWidth / largeHeight).toBeCloseTo(widescreen);
    expect(tileWidth / smallHeight).toBeCloseTo(widescreen);
    expect(
      largeHeight + largeCaption + gap + smallHeight + smallCaption,
    ).toBeCloseTo(200);
  });

  it('fits the first row at the top of a 350 by 95 body and scrolls to a whole second row', () => {
    const result = previewLayout(
      {width: 350, height: 95},
      {largeAspect: widescreen, smallAspects: others},
    );
    const first = result.largeHeight + result.largeCaption;
    const second = result.smallHeight + result.smallCaption;
    expect(result.largeWidth).toBe(96);
    expect(result.tileWidth).toBe(96);
    expect(first).toBeLessThanOrEqual(95);
    expect(second).toBeLessThanOrEqual(95);
    expect(first + result.gap + second).toBeGreaterThan(95);
  });

  it('fits one picture and its name in a 350 by 95 body without scrolling', () => {
    const result = previewLayout(
      {width: 350, height: 95},
      {largeAspect: widescreen, smallAspects: []},
    );
    expect(result.largeHeight + result.largeCaption).toBeCloseTo(95);
    expect(result.largeWidth / result.largeHeight).toBeCloseTo(widescreen);
    expect(result.largeCaption).toBeGreaterThan(0);
    expect(result.smallHeight).toBe(0);
  });

  it('gives the picture priority when even a compact caption would hide it', () => {
    const result = previewLayout(
      {width: 350, height: 55},
      {largeAspect: widescreen, smallAspects: []},
    );
    expect(result.largeCaption).toBe(0);
    expect(result.largeHeight).toBeCloseTo(55);
  });
});
