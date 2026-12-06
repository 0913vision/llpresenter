import {expect, it, vi} from 'vitest';
import {lyricsSlide} from '@fixtures/core/slides';
import {slideTiles} from '@core/slides';
import type {ShowService} from '@core/schema/services/showService';
import {serviceForOutput} from '@main/store/content/serviceForOutput';

vi.mock('electron', () => ({BrowserWindow: {}}));

it('keeps the same preloading data and removes notes from output service snapshots', () => {
  const publicSlide = lyricsSlide(1, 'First');
  const unchanged = lyricsSlide(2, 'Second');
  const service: ShowService = {
    id: 'service',
    revision: 1,
    name: 'Service',
    readOnly: false,
    rows: [{id: 'item', kind: 'song', title: 'Song'}],
    tiles: {
      item: slideTiles([{...publicSlide, notes: 'Private cue'}, unchanged], {
        kind: 'song',
        title: 'Song',
      }),
    },
  };
  const output = serviceForOutput(service);
  expect(output).toEqual({
    ...service,
    tiles: {
      item: slideTiles([publicSlide, unchanged], {kind: 'song', title: 'Song'}),
    },
  });
  expect(service.tiles['item']?.[0]?.slide.notes).toBe('Private cue');
  expect(serviceForOutput(service)).toBe(output);
  expect(serviceForOutput(null)).toBeNull();
});
