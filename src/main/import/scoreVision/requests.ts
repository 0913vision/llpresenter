import {InTurn} from '@core/common/inTurn';
import {createVisionReader} from './vision';

/** Sends one score image at a time to the local server. */
export function createLlmRequests(endpoint: string) {
  const turns = new InTurn();
  const vision = createVisionReader(endpoint);
  return {
    band: (image: Buffer, signal: AbortSignal) =>
      turns.run(() => vision.band(image, signal)),
    picture: (image: Buffer, count: number, signal: AbortSignal) =>
      turns.run(() => vision.picture(image, count, signal)),
  };
}
