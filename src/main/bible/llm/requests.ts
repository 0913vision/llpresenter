import {InTurn} from '@core/common/inTurn';
import type {BibleAiRequest} from '@core/schema/bible/bibleAi';
import {createChooser} from './chooser';
import {createVisionReader} from './vision';

/** Shares one server turn between an entire Bible comparison and each score image. */
export function createLlmRequests(endpoint: string) {
  const turns = new InTurn();
  const vision = createVisionReader(endpoint);
  return {
    choose: (request: BibleAiRequest, signal: AbortSignal) =>
      turns.run(() =>
        createChooser({endpoint, signal})(
          request.fullText,
          request.remaining,
          request.candidates,
        ),
      ),
    band: (image: Buffer, signal: AbortSignal) =>
      turns.run(() => vision.band(image, signal)),
    picture: (image: Buffer, count: number, signal: AbortSignal) =>
      turns.run(() => vision.picture(image, count, signal)),
  };
}
