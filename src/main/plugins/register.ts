import {app, shell, utilityProcess, type WebContents} from 'electron';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pluginEndpoints} from '@contracts/ipc/plugins';
import {IpcHost, pushToWindow} from '../base/ipcHost';
import type {Logger} from '../base/log';
import type {PluginProcess} from './process';
import {scanPlugins} from './scan';
import {pluginData} from './storage';
import {PluginSupervisor} from './supervisor';

interface Options {
  readonly ready: Promise<boolean>;
  readonly control: () => WebContents | undefined;
  readonly settings: () => WebContents | undefined;
  readonly log: Logger;
}

/** Connects the plugin supervisor to the two operator windows. */
export function registerPlugins({
  ready,
  control,
  settings,
  log,
}: Options): () => Promise<void> {
  const root = app.getPath('userData');
  const plugins = join(root, 'plugins');
  const data = join(root, 'plugin-data');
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
          value: {...value, panel: null},
          log,
        });
      }
    },
    async openFolder() {
      await mkdir(plugins, {recursive: true});
      if (await shell.openPath(plugins)) {
        throw new Error('Could not open the plugin folder');
      }
    },
    log,
  });
  const ipc = new IpcHost(log);
  ipc.query(pluginEndpoints.state, ({contents, isMainFrame}) =>
    isMainFrame && (contents === control() || contents === settings())
      ? supervisor.state(contents === control())
      : {entries: [], panel: null},
  );
  ipc.request(pluginEndpoints.command, (command, {contents, isMainFrame}) => {
    if (isMainFrame && contents === control()) {
      return supervisor.command(command);
    }
    if (
      isMainFrame &&
      contents === settings() &&
      command.kind !== 'open' &&
      command.kind !== 'close' &&
      command.kind !== 'action'
    ) {
      return supervisor.command(command);
    }
    return {error: '플러그인을 사용할 수 없습니다.'};
  });
  return async () => {
    ipc.close();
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
