import {create} from 'zustand';
import type {SongId} from '@core/schema/common/ids';

/** The library's current range, shared with the file menu. */
export const useBundleSelection = create<{songs: SongId[]}>(() => ({
  songs: [],
}));
