import type {SingleLiveCommand} from '@core/schema/live/liveCommand';
import type {MediaChoice, SlideLayer} from '@core/schema/live/live';
import {sendLive} from '../live';

/** Puts a slide on output, with the start of its item. */
export function sendSlideOutput(
  slide: SlideLayer,
  start?: SingleLiveCommand,
  origin?: 'grid-click',
): void {
  const command: SingleLiveCommand = {
    type: 'slide.show',
    slide,
    ...(origin === undefined ? {} : {origin}),
  };
  sendLive(
    start === undefined
      ? command
      : {type: 'live.batch', commands: [start, command]},
  );
}

/** A direct media choice replaces the slide; background macros stay separate. */
export function sendMediaOutput(media: MediaChoice): void {
  sendLive({
    type: 'live.batch',
    commands: [
      {type: 'layer.clear', target: 'slide'},
      {type: 'media.show', media},
    ],
  });
}
