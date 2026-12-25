import {describe, expect, it, vi} from 'vitest';
import type {LayoutChange} from '@core/schema/app/uiState';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {
  createIpcColumnWidthStore,
  createMemoryColumnWidthStore,
} from '@renderer/app/shell/columns/columnWidthStore';
import {
  createColumnWidthStore,
  loadColumnWidthStore,
  loadUiState,
} from '@renderer/app/shell/columns/loadColumnWidthStore';

describe('createMemoryColumnWidthStore', () => {
  it('returns what was saved, per size class', () => {
    const store = createMemoryColumnWidthStore();
    expect(store.load('normal')).toBeUndefined();
    store.save('normal', {left: 300, right: 500, prepRight: 320});
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 500,
      prepRight: 320,
    });
    expect(store.load('wide')).toBeUndefined();
  });
});

describe('createIpcColumnWidthStore', () => {
  const initial = {
    layout: {
      normal: {left: 300, right: 500, prepRight: 320, columns: 5},
      wide: {left: 320},
    },
  };

  it('loads the saved widths of a size class', () => {
    const store = createIpcColumnWidthStore(initial, () => undefined);
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 500,
      prepRight: 320,
    });
  });

  it('loads nothing for a class without both widths', () => {
    const store = createIpcColumnWidthStore(initial, () => undefined);
    expect(store.load('wide')).toBeUndefined();
    expect(store.load('narrow')).toBeUndefined();
  });

  it('loads nothing when no layout was saved', () => {
    const store = createIpcColumnWidthStore({}, () => undefined);
    expect(store.load('normal')).toBeUndefined();
  });

  it('sends each save once and loads the new widths afterwards', () => {
    const send = vi.fn<(change: LayoutChange) => void>();
    const store = createIpcColumnWidthStore(initial, send);
    store.save('normal', {left: 340, right: 500, prepRight: 320});
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      sizeClass: 'normal',
      left: 340,
      right: 500,
      prepRight: 320,
    });
    expect(store.load('normal')).toEqual({
      left: 340,
      right: 500,
      prepRight: 320,
    });
  });

  it('clamps both widths to their ranges after rounding, as the main process requires', () => {
    const send = vi.fn<(change: LayoutChange) => void>();
    const store = createIpcColumnWidthStore({}, send);
    store.save('normal', {left: 399.6, right: 720.4, prepRight: 320});
    expect(send).toHaveBeenLastCalledWith({
      sizeClass: 'normal',
      left: 400,
      right: 720,
      prepRight: 320,
    });
    store.save('normal', {left: 150, right: 100, prepRight: 320});
    expect(send).toHaveBeenLastCalledWith({
      sizeClass: 'normal',
      left: 200,
      right: 320,
      prepRight: 320,
    });
    store.save('normal', {left: 900, right: 2000, prepRight: 320});
    expect(send).toHaveBeenLastCalledWith({
      sizeClass: 'normal',
      left: 400,
      right: 720,
      prepRight: 320,
    });
  });

  it('sends a valid pair when only one column was dragged from an out-of-range saved width', () => {
    const send = vi.fn<(change: LayoutChange) => void>();
    const store = createIpcColumnWidthStore(
      {layout: {normal: {left: 300, right: 900, prepRight: 320}}},
      send,
    );
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 900,
      prepRight: 320,
    });
    store.save('normal', {left: 350, right: 900, prepRight: 320});
    expect(send).toHaveBeenCalledWith({
      sizeClass: 'normal',
      left: 350,
      right: 720,
      prepRight: 320,
    });
    expect(store.load('normal')).toEqual({
      left: 350,
      right: 720,
      prepRight: 320,
    });
  });

  it('sends whole pixels, because the main process rejects fractions', () => {
    const send = vi.fn<(change: LayoutChange) => void>();
    const store = createIpcColumnWidthStore({}, send);
    store.save('narrow', {left: 220.4, right: 359.6, prepRight: 320});
    expect(send).toHaveBeenCalledWith({
      sizeClass: 'narrow',
      left: 220,
      right: 360,
      prepRight: 320,
    });
    expect(store.load('narrow')).toEqual({
      left: 220,
      right: 360,
      prepRight: 320,
    });
  });
});

describe('loadColumnWidthStore', () => {
  it('keeps the widths in memory without the Electron API', async () => {
    const store = await loadColumnWidthStore(undefined);
    store.save('normal', {left: 300, right: 500, prepRight: 320});
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 500,
      prepRight: 320,
    });
  });

  it('starts from the saved state and sends saves to the main process', async () => {
    const setLayout = vi.fn<(change: LayoutChange) => void>();
    const api = mockLlpApi({
      ui: {
        get: () =>
          Promise.resolve({
            layout: {wide: {left: 320, right: 560, prepRight: 320}},
          }),
        setLayout,
      },
    });
    const store = await loadColumnWidthStore(api);
    expect(store.load('wide')).toEqual({left: 320, right: 560, prepRight: 320});
    store.save('wide', {left: 330, right: 560, prepRight: 320});
    expect(setLayout).toHaveBeenCalledWith({
      sizeClass: 'wide',
      left: 330,
      right: 560,
      prepRight: 320,
    });
  });

  it('logs the failure and starts from the defaults when the state cannot be read', async () => {
    const write = vi.fn();
    const setLayout = vi.fn<(change: LayoutChange) => void>();
    const api = mockLlpApi({
      ui: {get: () => Promise.reject(new Error('no answer')), setLayout},
      log: {write},
    });
    const store = await loadColumnWidthStore(api);
    expect(store.load('normal')).toBeUndefined();
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        message: 'could not read the UI state',
      }),
    );
    store.save('normal', {left: 300, right: 500, prepRight: 320});
    expect(setLayout).toHaveBeenCalledTimes(1);
  });
});

describe('loadUiState', () => {
  it('is empty without the Electron API', async () => {
    expect(await loadUiState(undefined)).toEqual({});
  });

  it('returns the state of the main process', async () => {
    const state = {
      layout: {wide: {left: 320, right: 560, prepRight: 320, columns: 6}},
    };
    const api = mockLlpApi({
      ui: {get: () => Promise.resolve(state), setLayout: () => undefined},
    });
    expect(await loadUiState(api)).toEqual(state);
  });

  it('logs the failure and is empty when the main process cannot answer', async () => {
    const write = vi.fn();
    const api = mockLlpApi({
      ui: {
        get: () => Promise.reject(new Error('no answer')),
        setLayout: () => undefined,
      },
      log: {write},
    });
    expect(await loadUiState(api)).toEqual({});
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        message: 'could not read the UI state',
      }),
    );
  });
});

describe('createColumnWidthStore', () => {
  it('loads panel heights per size class and saves only the changed rounded heights', () => {
    const setLayout = vi.fn<(change: LayoutChange) => void>();
    const store = createColumnWidthStore(mockLlpApi({ui: {setLayout}}), {
      layout: {
        normal: {
          left: 300,
          right: 500,
          rows: {'media.bin': 220, 'show.preview': 250},
        },
        narrow: {rows: {'media.bin': 168}},
      },
    });
    expect(store.loadRows?.('normal')).toEqual({
      'media.bin': 220,
      'show.preview': 250,
    });
    store.saveRows?.('normal', {'media.bin': 240.4});
    expect(setLayout).toHaveBeenCalledExactlyOnceWith({
      sizeClass: 'normal',
      rows: {'media.bin': 240},
    });
    expect(store.loadRows?.('normal')).toEqual({
      'media.bin': 240,
      'show.preview': 250,
    });
    expect(store.loadRows?.('narrow')).toEqual({'media.bin': 168});
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 500,
      prepRight: 320,
    });
  });

  it('keeps panel heights in memory across saves without the Electron API', () => {
    const store = createColumnWidthStore(undefined, {});
    store.saveRows?.('normal', {'media.bin': 220});
    store.saveRows?.('normal', {'show.preview': 260});
    expect(store.loadRows?.('normal')).toEqual({
      'media.bin': 220,
      'show.preview': 260,
    });
    expect(store.loadRows?.('narrow')).toBeUndefined();
  });
  it('starts from the given state and sends saves through the API', () => {
    const setLayout = vi.fn<(change: LayoutChange) => void>();
    const api = mockLlpApi({
      ui: {get: () => Promise.resolve({}), setLayout},
    });
    const store = createColumnWidthStore(api, {
      layout: {normal: {left: 300, right: 500, prepRight: 320}},
    });
    expect(store.load('normal')).toEqual({
      left: 300,
      right: 500,
      prepRight: 320,
    });
    store.save('normal', {left: 310, right: 500, prepRight: 320});
    expect(setLayout).toHaveBeenCalledWith({
      sizeClass: 'normal',
      left: 310,
      right: 500,
      prepRight: 320,
    });
  });

  it('keeps the widths in memory without the Electron API', () => {
    const store = createColumnWidthStore(undefined, {});
    store.save('wide', {left: 320, right: 560, prepRight: 320});
    expect(store.load('wide')).toEqual({left: 320, right: 560, prepRight: 320});
  });
});

it('clears a saved notes height without losing other rows', () => {
  const send = vi.fn();
  const store = createIpcColumnWidthStore(
    {layout: {normal: {rows: {'show.notes': 180, 'show.preview': 240}}}},
    send,
  );
  store.resetNotesHeight?.('normal');
  expect(store.loadRows?.('normal')).toEqual({'show.preview': 240});
  expect(send).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    resetNotesHeight: true,
  });
});
