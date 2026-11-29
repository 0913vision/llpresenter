import {shortcutCommands} from '@core/shortcuts';

/** Commands that act on output without opening a dialog or changing files. */
const allowed = new Set([
  'show.next',
  'show.previous',
  'show.quickReturn',
  'show.first',
  'show.last',
  'service.nextItem',
  'service.previousItem',
  'show.black',
  'clear.all',
  'clear.slide',
  'clear.media',
  'clear.prop',
  'clear.audio',
  'clear.message',
  'clear.undo',
  'item.stop',
  'stage.hideMessage',
  'output.audience',
  'output.broadcast',
  'output.stage',
  'media.nextBackground',
  'media.previousBackground',
  'audio.playPause',
  'audio.next',
  'audio.previous',
  'audio.fadeOut',
  'bible.nextVerse',
  'bible.previousVerse',
  ...Array.from({length: 10}, (_, index) => `bible.recent${index + 1}`),
]);

/** Commands that remote buttons may run, in shortcut-table order. */
export const remoteCommands = shortcutCommands
  .filter(
    command =>
      allowed.has(command.id) &&
      command.contexts.some(
        context => context === 'control' || context === 'show',
      ),
  )
  .map(({id, name, group}) => ({id, name, group}));
