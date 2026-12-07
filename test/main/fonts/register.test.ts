import {afterEach, expect, it, vi} from 'vitest';
import {outputEndpoints} from '@contracts/ipc/output';
import {fontFamilyFixture} from '@fixtures/core/fontCatalog';
import type {Logger} from '@main/base/log';
import {registerFonts} from '@main/fonts/register';

interface Event {
  readonly sender: object;
  readonly senderFrame: object;
}
type Handler = (event: Event) => unknown;
const native = vi.hoisted(() => ({
  handlers: new Map<string, Handler>(),
  read: vi.fn(),
  fromWebContents: vi.fn(),
}));
vi.mock('electron', () => ({
  app: {getPath: () => 'C:/font-test'},
  BrowserWindow: {
    fromWebContents: native.fromWebContents,
    getAllWindows: () => [],
  },
  ipcMain: {
    handle: (name: string, handler: Handler) =>
      native.handlers.set(name, handler),
    removeHandler: (name: string) => native.handlers.delete(name),
  },
}));
vi.mock('@main/fonts/windowsFonts', () => ({readWindowsFonts: native.read}));
vi.mock('@main/fonts/windowsFontStamp', () => ({
  readWindowsFontStamp: async () => 'a'.repeat(64),
}));
vi.mock('@main/fonts/catalogFile', () => ({
  readCatalogFile: async () => null,
  writeCatalogFile: async () => undefined,
}));

afterEach(() => {
  native.handlers.clear();
  vi.clearAllMocks();
});

it('answers the control page and its 화면 설정 and 환경설정 windows, refuses output pages, other pages and frames, and removes the handler', async () => {
  const contents = {mainFrame: {}, getURL: () => 'file:///app/index.html'};
  let closed = false;
  const control = {
    get webContents() {
      return closed ? null : contents;
    },
  };
  const log: Logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: async () => undefined,
  };
  native.read.mockResolvedValue([fontFamilyFixture()]);
  const stop = registerFonts(control, log);
  try {
    const ask = native.handlers.get(outputEndpoints.fonts.channel);
    if (ask === undefined) throw new Error('Missing fonts handler');
    expect(() => ask({sender: {}, senderFrame: contents.mainFrame})).toThrow(
      'Invalid',
    );
    expect(() => ask({sender: contents, senderFrame: {}})).toThrow('Invalid');
    const event = {
      sender: contents,
      senderFrame: contents.mainFrame,
    };
    const snapshot = native.handlers.get(outputEndpoints.fontSnapshot.channel);
    if (snapshot === undefined) {
      throw new Error('Missing font snapshot handler');
    }
    expect(() => snapshot({...event, senderFrame: {}})).toThrow('Invalid');
    expect(native.read).not.toHaveBeenCalled();
    await expect(ask(event)).resolves.toEqual([fontFamilyFixture()]);
    await expect(ask(event)).resolves.toEqual([fontFamilyFixture()]);
    const output = {
      mainFrame: {},
      getURL: () => 'file:///app/output.html?screen=main',
    };
    native.fromWebContents.mockReturnValue({});
    expect(() => ask({sender: output, senderFrame: output.mainFrame})).toThrow(
      'Invalid',
    );
    const screens = {
      ...output,
      getURL: () => 'file:///app/index.html?window=screens',
    };
    await expect(
      ask({sender: screens, senderFrame: screens.mainFrame}),
    ).resolves.toEqual([fontFamilyFixture()]);
    const settings = {
      ...output,
      getURL: () => 'file:///app/index.html?window=settings',
    };
    await expect(
      ask({sender: settings, senderFrame: settings.mainFrame}),
    ).resolves.toEqual([fontFamilyFixture()]);
    const foreignSettings = {
      ...settings,
      getURL: () => 'file:///other/index.html?window=settings',
    };
    expect(() =>
      ask({sender: foreignSettings, senderFrame: foreignSettings.mainFrame}),
    ).toThrow('Invalid');
    expect(() => ask({sender: settings, senderFrame: {}})).toThrow('Invalid');
    closed = true;
    expect(() =>
      ask({sender: settings, senderFrame: settings.mainFrame}),
    ).toThrow('Invalid font catalog request');
    expect(native.read).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
  expect(native.handlers.has(outputEndpoints.fonts.channel)).toBe(false);
  expect(native.handlers.has(outputEndpoints.fontSnapshot.channel)).toBe(false);
});

it('drops quietly a request of a 환경설정 window that was just closed', () => {
  const control = {
    webContents: {mainFrame: {}, getURL: () => 'file:///app/index.html'},
  };
  const log: Logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: async () => undefined,
  };
  const stop = registerFonts(control, log);
  try {
    const ask = native.handlers.get(outputEndpoints.fonts.channel);
    if (ask === undefined) throw new Error('Missing fonts handler');
    const closing = {
      id: 8,
      mainFrame: {},
      isDestroyed: () => false,
      getURL: () => 'file:///app/index.html?window=settings',
    };
    native.fromWebContents.mockReturnValue(null);
    expect(() =>
      ask({sender: closing, senderFrame: closing.mainFrame}),
    ).toThrow('closed window');
    expect(log.info).toHaveBeenCalledWith(
      'Dropped a font catalog request of a closed window',
      {id: 8, url: 'file:///app/index.html?window=settings'},
    );
    expect(log.warn).not.toHaveBeenCalled();
    expect(native.read).not.toHaveBeenCalled();
  } finally {
    stop();
  }
  expect(native.handlers.has(outputEndpoints.fonts.channel)).toBe(false);
  expect(native.handlers.has(outputEndpoints.fontSnapshot.channel)).toBe(false);
});
