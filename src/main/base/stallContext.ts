import {app, BrowserWindow, powerMonitor} from 'electron';
import {contentsForLog} from './renderers/pageUrl';

const POWER_AGE_MS = 60_000;

function roleOf(win: BrowserWindow): string {
  const {url} = contentsForLog(win.webContents);
  if (!url) return 'unknown';
  if (url.startsWith('data:')) return 'splash';
  if (!URL.canParse(url)) return 'unknown';
  const {pathname, searchParams} = new URL(url);
  if (pathname.endsWith('/index.html')) {
    return searchParams.get('window') ?? 'control';
  }
  if (pathname.endsWith('/analysis.html')) return 'analysis';
  if (!pathname.endsWith('/output.html')) return 'unknown';
  if (searchParams.has('audio')) return 'audio';
  if (searchParams.has('ndi')) return 'ndi';
  if (searchParams.has('presenter')) return 'presenter';
  return 'output';
}

export function watchStallContext() {
  const stops = new Map<BrowserWindow, () => void>();
  const moving = new WeakSet<BrowserWindow>();
  const resizing = new WeakSet<BrowserWindow>();
  function watch(win: BrowserWindow): void {
    const move = () => moving.add(win);
    const moved = () => moving.delete(win);
    const resize = () => resizing.add(win);
    const resized = () => resizing.delete(win);
    const stop = () => {
      win.off('will-move', move);
      win.off('moved', moved);
      win.off('will-resize', resize);
      win.off('resized', resized);
      win.off('closed', stop);
      stops.delete(win);
    };
    win.on('will-move', move);
    win.on('moved', moved);
    win.on('will-resize', resize);
    win.on('resized', resized);
    win.once('closed', stop);
    stops.set(win, stop);
  }
  const created = (_event: Electron.Event, win: BrowserWindow) => watch(win);
  app.on('browser-window-created', created);
  for (const win of BrowserWindow.getAllWindows()) watch(win);

  let lastPower: {event: string; at: number} | undefined;
  const record = (event: string) => () => {
    lastPower = {event, at: Date.now()};
  };
  const suspend = record('suspend');
  const resume = record('resume');
  const lock = record('lock-screen');
  const unlock = record('unlock-screen');
  powerMonitor.on('suspend', suspend);
  powerMonitor.on('resume', resume);
  powerMonitor.on('lock-screen', lock);
  powerMonitor.on('unlock-screen', unlock);

  return {
    snapshot: () => {
      const windows = BrowserWindow.getAllWindows().map(win => ({
        role: roleOf(win),
        focused: win.isFocused(),
        minimized: win.isMinimized(),
        moving: moving.has(win),
        resizing: resizing.has(win),
      }));
      const ageMs = lastPower ? Date.now() - lastPower.at : Infinity;
      return {
        windows,
        ...(lastPower && ageMs >= 0 && ageMs < POWER_AGE_MS
          ? {power: {event: lastPower.event, ageMs}}
          : {}),
      };
    },
    stop: () => {
      app.off('browser-window-created', created);
      for (const stop of stops.values()) stop();
      powerMonitor.off('suspend', suspend);
      powerMonitor.off('resume', resume);
      powerMonitor.off('lock-screen', lock);
      powerMonitor.off('unlock-screen', unlock);
    },
  };
}
