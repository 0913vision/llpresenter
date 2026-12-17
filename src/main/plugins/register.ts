import {
  app,
  BrowserWindow,
  protocol,
  shell,
  utilityProcess,
  type WebContents,
} from 'electron';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pluginEndpoints} from '@contracts/ipc/plugins';
import {PLUGIN_SCHEME} from '@core/schema/plugins/uiMessage';
import {IpcHost, pushToWindow} from '../base/ipcHost';
import {pluginTheme, pluginUiBridge} from './hostAssets';
import type {PluginProcess} from './process';
import {createPluginHandler} from './protocol';
import {scanPlugins} from './scan';
import {pluginData} from './storage';
import {PluginSupervisor} from './supervisor';
import {createPluginWindow, type PluginWindowOptions} from './window';

interface Options extends PluginWindowOptions {
  readonly ready: Promise<boolean>;
  readonly control: () => WebContents | undefined;
  readonly settings: () => WebContents | undefined;
}

/** Connects the plugin supervisor to the operator and plugin windows. */
export function registerPlugins({
  ready,
  control,
  settings,
  log,
  ...placement
}: Options): () => Promise<void> {
  const root = app.getPath('userData');
  const plugins = join(root, 'plugins');
  const data = join(root, 'plugin-data');
  const windows = new Map<number, WebContents>();
  const windowKeys = new WeakMap<WebContents, number>();
  const supervisor = new PluginSupervisor({
    ready,
    scan: () => scanPlugins(plugins),
    data: id => pluginData(data, id),
    start: forkPlugin,
    appVersion: app.getVersion(),
    changed: (value, inventory) => {
      const operator = control();
      if (operator) {
        pushToWindow(operator, pluginEndpoints.changed, {value, log});
      }
      const preferences = settings();
      if (inventory && preferences) {
        pushToWindow(preferences, pluginEndpoints.changed, {
          value: {entries: value.entries, panel: null},
          log,
        });
      }
      for (const [key, contents] of windows) {
        pushToWindow(contents, pluginEndpoints.changed, {
          value: supervisor.windowState(key),
          log,
        });
      }
    },
    deliver: (key, value) => {
      const contents = windows.get(key);
      if (contents) pushToWindow(contents, pluginEndpoints.ui, {value, log});
    },
    openWindow: ({key, page, closed}) => {
      const operator = control();
      const owner = operator && BrowserWindow.fromWebContents(operator);
      if (!owner) return undefined;
      const window = createPluginWindow(owner.getBounds(), page, {
        ...placement,
        log,
      });
      const {win, contents} = window;
      windows.set(key, contents);
      windowKeys.set(contents, key);
      win.once('closed', () => {
        if (windows.get(key) === contents) windows.delete(key);
        windowKeys.delete(contents);
        closed();
      });
      return window;
    },
    async openFolder() {
      await mkdir(plugins, {recursive: true});
      if (await shell.openPath(plugins)) {
        throw new Error('Could not open the plugin folder');
      }
    },
    log,
  });
  protocol.handle(
    PLUGIN_SCHEME,
    createPluginHandler({
      folderFor: id => supervisor.folderFor(id),
      theme: pluginTheme,
      bridge: pluginUiBridge,
    }),
  );
  const ipc = new IpcHost(log);
  function keyOf(contents: WebContents): number | undefined {
    const key = windowKeys.get(contents);
    return key !== undefined && windows.get(key) === contents ? key : undefined;
  }
  ipc.query(pluginEndpoints.state, ({contents, isMainFrame}) => {
    if (isMainFrame) {
      if (contents === control()) return supervisor.state(true);
      if (contents === settings()) return supervisor.state(false);
      const key = keyOf(contents);
      if (key !== undefined) return supervisor.windowState(key);
    }
    return {entries: [], panel: null};
  });
  ipc.request(pluginEndpoints.command, (command, {contents, isMainFrame}) => {
    if (isMainFrame) {
      const key = keyOf(contents);
      if (key !== undefined) return supervisor.windowCommand(key, command);
    }
    if (
      isMainFrame &&
      command.kind !== 'frame-ready' &&
      command.kind !== 'ui' &&
      (contents === control() ||
        (contents === settings() &&
          command.kind !== 'open' &&
          command.kind !== 'close'))
    ) {
      return supervisor.command(command);
    }
    return {error: '플러그인을 사용할 수 없습니다.'};
  });
  return async () => {
    ipc.close();
    protocol.unhandle(PLUGIN_SCHEME);
    await supervisor[Symbol.asyncDispose]();
  };
}

function forkPlugin(id: string): PluginProcess {
  const child = utilityProcess.fork(join(__dirname, 'pluginHost.js'), [], {
    serviceName: `Plugin: ${id}`,
    stdio: 'ignore',
  });
  return {
    postMessage: message => child.postMessage(message),
    watch({message, exit}) {
      child.on('message', message);
      child.once('exit', () => {
        child.removeListener('message', message);
        exit();
      });
    },
    kill: () => {
      child.kill();
    },
  };
}
