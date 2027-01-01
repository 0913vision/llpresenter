import {mainStall} from '../../base/mainStall';
import {app, dialog, type BrowserWindow, type WebContents} from 'electron';
import {basename, extname} from 'node:path';
import {pictureFileName} from '@core/schema/media/mediaPath';
import {serviceEndpoints} from '@contracts/ipc/service';
import {
  BUNDLE_LIMITS,
  type BundleOperation,
  type BundleReply,
} from '@core/schema/services/bundle';
import {IpcHost} from '../../base/ipcHost';
import {writeFileAtomically} from '../../base/files/atomicWrite';
import type {DataStore} from '../../store/register';
import type {Logger} from '../../base/log';
import type {WindowMode} from '../../base/renderers/windowMode';

interface ControlOwner {
  readonly window: BrowserWindow;
  readonly webContents: WebContents | null;
}
import {ZipSizeError} from '../zip';
import {decodeBundle, encodeBundle, readBounded} from './contents';
import {exportContents, importContents} from './transfer';

const filters = [{name: 'LoveLight 묶음 파일', extensions: ['llbundle']}];
function safeName(name: string) {
  return pictureFileName(name.slice(0, 120));
}
async function choose(
  control: ControlOwner,
  offscreen: boolean,
  name?: string,
) {
  if (offscreen) {
    return process.env[
      name === undefined ? 'LLP_TEST_BUNDLE_IMPORT' : 'LLP_TEST_BUNDLE_EXPORT'
    ];
  }
  const finish = mainStall.busy('dialog');
  try {
    if (name === undefined) {
      const result = await dialog.showOpenDialog(control.window, {
        filters,
        properties: ['openFile'],
      });
      return result.canceled ? undefined : result.filePaths[0];
    }
    const result = await dialog.showSaveDialog(control.window, {
      filters,
      defaultPath: `${safeName(name)}.llbundle`,
    });
    if (result.canceled || !result.filePath) return undefined;
    return result.filePath.toLowerCase().endsWith('.llbundle')
      ? result.filePath
      : `${result.filePath}.llbundle`;
  } finally {
    finish();
  }
}

export function registerBundle(
  {
    data,
    log,
    windowMode,
  }: {data: DataStore; log: Logger; windowMode: WindowMode},
  control: ControlOwner,
) {
  const ipc = new IpcHost(log);
  let active: Promise<BundleReply> | undefined;
  async function transfer(operation: BundleOperation): Promise<BundleReply> {
    const [content, media] = await Promise.all([data.content, data.media]);
    if (!content || !media) return {kind: 'failed', reason: 'file'};
    if (operation.kind === 'import') {
      const finish = mainStall.busy('bundle import');
      try {
        const file = await choose(control, windowMode === 'offscreen');
        if (!file) return {kind: 'cancelled'};
        const bytes = await readBounded(file, BUNDLE_LIMITS.bytes);
        let bundle: ReturnType<typeof decodeBundle>;
        try {
          bundle = decodeBundle(
            bytes,
            new Set(media.pictures.map(row => row.id)),
          );
        } catch (error: unknown) {
          log.warn('Invalid bundle', error);
          return {
            kind: 'failed',
            reason: error instanceof ZipSizeError ? 'size' : 'invalid',
          };
        }
        const folder = `가져온 미디어/${safeName(basename(file, extname(file)))}`;
        return await importContents({content, media}, bundle, folder);
      } finally {
        finish();
      }
    }
    const source = exportContents(content, media, operation);
    const name =
      source.service?.name ??
      (source.songs.length === 1
        ? source.songs[0]?.title
        : `곡 ${source.songs.length}개`);
    const file = await choose(control, windowMode === 'offscreen', name);
    if (!file) return {kind: 'cancelled'};
    const {bytes, missingMedia} = await encodeBundle(
      source,
      app.getVersion(),
      id => media.fileOf(id),
    );
    const result = await writeFileAtomically(file, bytes);
    return result.ok
      ? {
          kind: 'exported',
          name: basename(file),
          ...(missingMedia ? {missingMedia} : {}),
        }
      : {kind: 'failed', reason: 'file'};
  }
  ipc.request(serviceEndpoints.bundle, async (operation, caller) => {
    if (
      !caller.isMainFrame ||
      caller.contents !== control.webContents ||
      active
    ) {
      return {kind: 'failed', reason: 'file'};
    }
    active = transfer(operation);
    try {
      return await active;
    } catch (error: unknown) {
      log.warn('Bundle transfer failed', error);
      return {
        kind: 'failed',
        reason: error instanceof ZipSizeError ? 'size' : 'file',
      };
    } finally {
      active = undefined;
    }
  });
  return async () => {
    ipc.close();
    await active?.catch(() => undefined);
  };
}
