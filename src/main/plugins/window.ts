import type {Input, Rectangle} from 'electron';
import type {PluginWindowPlacement} from '@core/schema/app/appConfig';
import {pluginPageUrl} from '@core/schema/plugins/uiMessage';
import tokens from '../../../design/system/project/tokens.json';
import type {Logger} from '../base/log';
import {createToolWindow, loadToolWindow} from '../base/renderers/toolWindow';
import type {WindowMode} from '../base/renderers/windowMode';
import type {PluginWindowPage} from './controlWindow';

const MINIMUM_SIZE = {width: 280, height: 180};
const HEADER_HEIGHT = Number.parseInt(
  tokens.size.tokens.find(token => token.name === 'size-panel-header')?.value ??
    '34px',
  10,
);

/** Gives a plugin window access to its section of the app config. */
export interface PluginWindowOptions {
  readonly mode: WindowMode;
  readonly log: Logger;
  readonly saved: (id: string) => PluginWindowPlacement | undefined;
  readonly remember: (placement: PluginWindowPlacement) => void;
}

function isEscape(input: Input): boolean {
  return (
    input.type === 'keyDown' &&
    input.key === 'Escape' &&
    !input.isComposing &&
    !input.control &&
    !input.alt &&
    !input.meta &&
    !input.shift
  );
}

export function createPluginWindow(
  controlBounds: Rectangle,
  {id, name, ui}: PluginWindowPage,
  {mode, log, saved, remember}: PluginWindowOptions,
) {
  const {win, rememberPlacement} = createToolWindow(controlBounds, {
    title: name,
    mode,
    saved: saved(id),
    initialSize: {width: ui.width, height: ui.height + HEADER_HEIGHT},
    minimumSize: MINIMUM_SIZE,
    fallbackWhenOffscreen: true,
    remember: bounds => remember({...bounds, id, maximized: false}),
  });
  const contents = win.webContents;
  const pageUrl = pluginPageUrl(id, ui.page);
  const close = (): void => {
    if (win.isDestroyed()) return;
    rememberPlacement();
    win.destroy();
  };
  let ready = false;
  const focus = (): void => {
    if (mode !== 'normal' || !ready || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    if (win.isVisible()) win.focus();
    else win.show();
  };
  contents.on('will-frame-navigate', details => {
    if (!details.isMainFrame && details.url !== pageUrl) {
      details.preventDefault();
    }
  });
  contents.on('before-input-event', (event, input) => {
    if (!isEscape(input)) return;
    event.preventDefault();
    close();
  });
  contents.on('will-prevent-unload', event => event.preventDefault());
  win.once('ready-to-show', () => {
    ready = true;
    focus();
  });
  loadToolWindow(
    win,
    {name: 'index', query: {window: 'plugin'}},
    {log, description: 'plugin'},
  );
  return {win, contents, focus, close};
}
