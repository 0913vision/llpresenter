import {
  app,
  protocol,
  shell,
  utilityProcess,
  type Input,
  type Event,
  type WebContents,
  type WebContentsWillFrameNavigateEventParams,
} from 'electron';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pluginEndpoints} from '@contracts/ipc/plugins';
import {PLUGIN_SCHEME, pluginPageUrl} from '@core/schema/plugins/uiMessage';
import {IpcHost, pushToWindow} from '../base/ipcHost';
import type {Logger} from '../base/log';
import {pluginTheme, pluginUiBridge} from './hostAssets';
import type {PluginProcess} from './process';
import {createPluginHandler} from './protocol';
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
    deliver: value => {
      const operator = control();
      if (operator) pushToWindow(operator, pluginEndpoints.ui, {value, log});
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
  const operator = control();
  const guardNavigation = (
    details: Event<WebContentsWillFrameNavigateEventParams>,
  ): void => {
    if (details.isMainFrame) return;
    const page = supervisor.openPage();
    if (
      page === undefined ||
      details.url !== pluginPageUrl(page.id, page.page)
    ) {
      details.preventDefault();
    }
  };
  const onInput = (event: Event, input: Input): void => {
    if (
      input.type === 'keyDown' &&
      input.key === 'Escape' &&
      !input.isComposing &&
      !input.control &&
      !input.alt &&
      !input.meta &&
      !input.shift &&
      operator?.focusedFrame?.parent &&
      supervisor.closeWindow()
    ) {
      event.preventDefault();
    }
  };
  operator?.on('will-frame-navigate', guardNavigation);
  operator?.on('before-input-event', onInput);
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
      command.kind !== 'frame-ready' &&
      command.kind !== 'ui'
    ) {
      return supervisor.command(command);
    }
    return {error: '플러그인을 사용할 수 없습니다.'};
  });
  return async () => {
    ipc.close();
    protocol.unhandle(PLUGIN_SCHEME);
    if (operator && !operator.isDestroyed()) {
      operator.off('will-frame-navigate', guardNavigation);
      operator.off('before-input-event', onInput);
    }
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
