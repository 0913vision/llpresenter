import {app} from 'electron';
import {join} from 'node:path';
import {launchEndpoints} from '@contracts/ipc/launch';
import {VIEW_TASK_IDS} from '@core/schema/app/launch';
import {IpcHost, type Caller} from '../base/ipcHost';
import {registerRemote} from './remote';
import {registerFonts} from '../fonts/register';
import {registerBundle} from '../import/bundle/register';
import {registerTextImport} from '../import/text/registerTextImport';
import {registerPowerPointImport} from '../import/powerpoint/registerPowerPoint';
import {registerMediaBackend} from '../media/register';
import {registerSongReveal} from '../store/content/revealSong';
import {recoveryMarkerRemoved} from '../update/recovery';
import {registerUpdates, updatesAllowed} from '../update/register';
import {registerPlugins} from '../plugins/register';
import {registerYoutube} from '../youtube/register';
import {
  cancelRestartOutputs,
  saveRestartOutputs,
} from '../update/restartOutputs';
import {registerSettingsWindow} from '../windows/settingsWindow';
import type {ControlOwner} from './controlOwner';
import type {Foundation} from './foundation';
import type {Services} from './services';

/** The parts that work for the control window. */
export type ControlFeatures = ReturnType<typeof startControlFeatures>;

/** Tells when the control window has its data, which ends the launch. */
function watchReadiness(
  {data, launch, launchIdle, log, shutdown}: Foundation,
  control: ControlOwner,
): void {
  const ipc = new IpcHost(log);
  const isControl = ({contents, isMainFrame}: Caller): boolean =>
    contents === control.webContents && isMainFrame;
  ipc.message(
    launchEndpoints.preparing,
    ({task, done, total, ended}, caller) => {
      if (!isControl(caller)) return;
      launch.advance(task, done, total);
      if (ended) launch.finish(task);
    },
  );
  ipc.signal(launchEndpoints.ready, caller => {
    if (!isControl(caller)) return;
    for (const task of VIEW_TASK_IDS) launch.finish(task);
    data.content.then(
      () => launchIdle.serviceReady(),
      (error: unknown) => log.warn('Could not confirm launch readiness', error),
    );
  });
  shutdown.add({
    name: 'stop startup readiness',
    run: () => {
      ipc.close();
    },
  });
}

function startUpdates(
  foundation: Foundation,
  control: ControlOwner,
  settingsContents: () => Electron.WebContents | undefined,
): void {
  const {store, data, launchIdle, recoveryFolder, windowMode, log, shutdown} =
    foundation;
  const stop = registerUpdates({
    settingsContents,
    control,
    store,
    log,
    shutdown,
    ready: launchIdle.ready,
    version: app.getVersion(),
    verifyClean: () => recoveryMarkerRemoved(recoveryFolder),
    savePending: data.savePending,
    resumeAfterCancelledInstall: () => control.resumeClosing(),
    prepareRestart: async version => {
      await store.settled();
      return saveRestartOutputs({
        folder: recoveryFolder,
        version,
        state: store.state,
        log,
      });
    },
    cancelRestart: () => cancelRestartOutputs(recoveryFolder),
    enabled: updatesAllowed({
      packaged: app.isPackaged,
      platform: process.platform,
      testing: windowMode === 'offscreen' || process.env.NODE_ENV === 'test',
    }),
  });
  shutdown.add({name: 'stop update channels', run: stop});
}

/** Starts what works for the control window that `control` has. */
export function startControlFeatures(
  foundation: Foundation,
  {analysis, vision}: Services,
  control: ControlOwner,
) {
  const {data, appConfig, zoom, launchIdle, windowMode, log, shutdown} =
    foundation;
  watchReadiness(foundation, control);
  shutdown.add({
    name: 'stop remote control',
    run: registerRemote(foundation, control),
  });
  const settingsWindow = registerSettingsWindow({
    config: appConfig,
    get control() {
      return control.window;
    },
    zoom,
    mode: windowMode,
    log,
    screens: {config: appConfig},
  });
  const stopFonts = registerFonts(control, log, launchIdle.ready);
  shutdown.confirmWith(
    async requireSaved =>
      (await settingsWindow.close(requireSaved)) &&
      (await control.confirmClose(requireSaved)),
  );
  startUpdates(foundation, control, () => settingsWindow.webContents);
  const stopYoutube = registerYoutube(control, log, {
    settings: data.settings,
    apply: data.applySettingsEdit,
    serviceName: async id => (await data.content)?.service(id)?.service.name,
    settingsContents: () => settingsWindow.webContents,
    windowMode,
  });
  shutdown.add({name: 'stop YouTube channels', run: stopYoutube});
  const stopPlugins = registerPlugins({
    ready: launchIdle.ready,
    control: () => control.webContents ?? undefined,
    settings: () => settingsWindow.webContents,
    mode: windowMode,
    saved: id => appConfig.pluginWindow(id),
    remember: placement => appConfig.setPluginWindow(placement),
    log,
  });
  let pluginsStopped: Promise<void> | undefined;
  shutdown.add({
    name: 'begin stopping plugins',
    run: () => {
      pluginsStopped = stopPlugins().catch((error: unknown) => {
        log.warn('Could not finish stopping plugins', error);
      });
    },
  });
  const stopMediaBackend = registerMediaBackend({
    uiState: appConfig,
    get control() {
      return control.window;
    },
    windowMode,
    log,
    settings: data.settings,
    port: data.mediaBackend,
    media: data.media,
    analysis,
    live: foundation.store,
  });
  const stopSongReveal = registerSongReveal({
    fileOf: async songId =>
      (await data.content)?.storedSongs().get(songId)?.file,
    windowMode,
    log,
  });
  const stopBundle = registerBundle(foundation, control);
  const stopTextImport = registerTextImport({
    uiState: appConfig,
    get control() {
      return control.window;
    },
    windowMode,
    log,
  });
  const stopPowerPointImport = registerPowerPointImport({
    vision,
    uiState: appConfig,
    get control() {
      return control.window;
    },
    windowMode,
    log,
    media: data.media,
    startedFile: join(app.getPath('userData'), 'powerpoint-started.txt'),
  });
  return {
    settingsWindow,
    finishStoppingPlugins: () => pluginsStopped,
    stopFonts,
    stopMediaBackend,
    stopSongReveal,
    stopBundle,
    stopTextImport,
    stopPowerPointImport,
  };
}
