import {describe, expect, it} from 'vitest';
import {templateOrder, ids} from '@fixtures/core/serviceList';
import {lyricsSlide, slideId} from '@fixtures/core/slides';
import {changedPlace} from '@core/services/changedPlace';
import type {ServiceItem} from '@core/schema/services/service';
import type {Slide} from '@core/schema/slides/slide';

function withSlides(
  order: readonly ServiceItem[],
  itemId: string,
  slides: readonly Slide[],
): ServiceItem[] {
  return order.map(item =>
    item.id === itemId && 'slides' in item ? {...item, slides} : item,
  );
}

describe('changed place', () => {
  const base = withSlides(templateOrder, ids.doxology, [
    lyricsSlide(1, '하나'),
    lyricsSlide(2, '둘'),
    lyricsSlide(3, '셋'),
  ]);

  it('finds the slide whose text came back', () => {
    const edited = withSlides(base, ids.doxology, [
      lyricsSlide(1, '하나'),
      lyricsSlide(2, '둘 고침'),
      lyricsSlide(3, '셋'),
    ]);
    expect(changedPlace(edited, base)).toEqual({
      itemId: ids.doxology,
      slideId: slideId(2),
    });
  });

  it('finds a slide that comes back after it was deleted', () => {
    const deleted = withSlides(base, ids.doxology, [
      lyricsSlide(1, '하나'),
      lyricsSlide(3, '셋'),
    ]);
    expect(changedPlace(deleted, base)).toEqual({
      itemId: ids.doxology,
      slideId: slideId(2),
    });
  });

  it('ignores the shift after removing the first, middle or last item', () => {
    for (const index of [0, 2, base.length - 1]) {
      const shorter = base.filter((_, at) => at !== index);
      expect(changedPlace(base, shorter)).toBeUndefined();
      expect(changedPlace(shorter, base)).toEqual({itemId: base[index]?.id});
    }
  });

  it('finds the moved item in both directions without a slide', () => {
    const moved = [...base];
    const [item] = moved.splice(1, 1);
    if (!item) throw new Error('Missing sample item');
    moved.splice(4, 0, item);
    expect(changedPlace(base, moved)).toEqual({itemId: item.id});
    expect(changedPlace(moved, base)).toEqual({itemId: item.id});
  });

  it('finds the first moved item of a block', () => {
    const moved = [...base.slice(0, 1), ...base.slice(3), ...base.slice(1, 3)];
    expect(changedPlace(base, moved)).toEqual({itemId: ids.doxology});
  });

  it('finds the moved slide and ignores a slide removal', () => {
    const reordered = withSlides(base, ids.doxology, [
      lyricsSlide(2, '둘'),
      lyricsSlide(3, '셋'),
      lyricsSlide(1, '하나'),
    ]);
    expect(changedPlace(base, reordered)).toEqual({
      itemId: ids.doxology,
      slideId: slideId(1),
    });
    const shorter = withSlides(base, ids.doxology, [
      lyricsSlide(1, '하나'),
      lyricsSlide(3, '셋'),
    ]);
    expect(changedPlace(base, shorter)).toEqual({itemId: ids.doxology});
  });

  it('chooses the first changed item even when another slide changed later', () => {
    const edited = withSlides(base, ids.nearer, [lyricsSlide(4, 'New')]);
    expect(
      changedPlace(
        base,
        edited.map(item =>
          item.id === ids.doxology ? {...item, name: 'Renamed'} : item,
        ),
      ),
    ).toEqual({itemId: ids.doxology});
  });

  it('finds an item that comes back, and the first of two swapped items', () => {
    const removed = base.filter(item => item.id !== ids.nearer);
    expect(changedPlace(removed, base)).toEqual({itemId: ids.nearer});
    const [first, second, third, ...rest] = base;
    if (!first || !second || !third) throw new Error('Missing sample items');
    expect(changedPlace([first, third, second, ...rest], base)?.itemId).toBe(
      ids.doxology,
    );
  });

  it('gives nothing when the order only lost items', () => {
    const header: ServiceItem = {
      id: ids.pastHeader,
      kind: 'header',
      name: '더',
    };
    expect(changedPlace([...base, header], base)).toBeUndefined();
  });
});
