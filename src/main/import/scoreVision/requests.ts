import {InTurn} from '@core/common/inTurn';
import {createVisionReader} from './vision';
import type {Logger} from '../../base/log';

/** Sends one score image at a time to the local server. */
export function createLlmRequests(
  endpoint: string,
  log?: Pick<Logger, 'warn'>,
) {
  const turns = new InTurn();
  const vision = createVisionReader(endpoint, log);
  return {
    spacing: (line: string, signal: AbortSignal) =>
      turns.run(() => vision.spacing(line, signal)),
    band: (image: Buffer, signal: AbortSignal) =>
      turns.run(() => vision.band(image, signal)),
    picture: (image: Buffer, count: number, signal: AbortSignal) =>
      turns.run(() => vision.picture(image, count, signal)),
  };
}
