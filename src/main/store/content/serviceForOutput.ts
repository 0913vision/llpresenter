import {BrowserWindow} from 'electron';
import {serviceEndpoints} from '@contracts/ipc/service';
import type {ShowService, ShowTile} from '@core/schema/services/showService';
import {pushToWindow} from '../../base/ipcHost';
import type {Logger} from '../../base/log';
import {isOutputPage} from '../../base/renderers/page';

const outputServices = new WeakMap<ShowService, ShowService>();

function withoutNote(tile: ShowTile): ShowTile {
  const {notes, ...slide} = tile.slide;
  return notes === undefined ? tile : {...tile, slide};
}

/** Gives output preloading the service projection with operator notes removed. */
export function serviceForOutput(
  service: ShowService | null,
): ShowService | null {
  if (service === null) return null;
  const cached = outputServices.get(service);
  if (cached !== undefined) return cached;
  const tiles = Object.fromEntries(
    Object.entries(service.tiles).map(([id, deck]) => [
      id,
      deck.map(withoutNote),
    ]),
  );
  const projection = {...service, tiles};
  outputServices.set(service, projection);
  return projection;
}

/** Sends each window the service projection it uses. */
export function publishOpenService(
  service: ShowService | null,
  log: Logger,
): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    const contents = win.webContents;
    const value = isOutputPage(contents) ? serviceForOutput(service) : service;
    pushToWindow(contents, serviceEndpoints.changed, {value, log});
  }
}
