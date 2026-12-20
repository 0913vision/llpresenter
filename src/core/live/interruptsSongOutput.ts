import type {LiveCommand} from '@core/schema/live/liveCommand';

/** Whether this command interrupts pending song-output navigation. */
export function interruptsSongOutput(command: LiveCommand): boolean {
  switch (command.type) {
    case 'slide.show':
    case 'media.show':
    case 'clear.undo':
    case 'item.stop':
    case 'item.restore':
    case 'item.toggle':
      return true;
    case 'layer.clear':
    case 'layer.clear.toggle':
      return ['all', 'slide', 'media'].includes(command.target);
    case 'live.batch':
      return command.commands.some(interruptsSongOutput);
    case 'screen.testPattern.set':
      return command.on;
    case 'message.show':
    case 'media.play':
    case 'media.pause':
    case 'media.seek':
    case 'media.restart':
    case 'media.properties.refresh':
    case 'output.set':
    case 'output.toggle':
    case 'prop.toggle':
    case 'timer.toggle':
    case 'audio.toggle':
    case 'black.toggle':
    case 'slide.update':
    case 'stage.timer.set':
    case 'stage.message.set':
    case 'prop.set':
    case 'message.send':
    case 'message.expire':
    case 'overlay.clear':
    case 'timer.start':
    case 'timer.pause':
    case 'timer.reset':
    case 'audio.play':
    case 'audio.pause':
    case 'audio.next':
    case 'audio.previous':
    case 'audio.fadeOut':
    case 'audio.fadeOut.complete':
    case 'audio.volume.set':
    case 'macro.run':
    case 'item.start':
    case 'themes.refresh':
    case 'monitors.identify':
    case 'screen.settings.apply':
      return false;
    default: {
      const unhandled: never = command;
      return unhandled;
    }
  }
}
