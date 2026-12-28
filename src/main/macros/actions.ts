import type {SingleLiveCommand} from '@core/schema/live/liveCommand';
import {mediaLoops} from '@core/media';
import {MissingLiveTargetError} from '../live/commandErrors';
import {defineMacroAction, MacroActionRegistry} from './actionRegistry';
import {fillMessageText} from '@core/overlays';
import type {ActionResolution} from './types';

function command(value: SingleLiveCommand): ActionResolution {
  return {kind: 'commands', commands: [value]};
}

/**
 * The target an action names, or a throw of a missing target error that names
 * its kind and id.
 */
export function requireMacroTarget<T>(
  target: T | undefined,
  kind: string,
  id: string,
): T {
  if (target === undefined) throw new MissingLiveTargetError({kind, id});
  return target;
}

/** The handlers of every kind of action that a 매크로 can hold. */
export const macroActionHandlers = [
  defineMacroAction({
    kind: 'clearAll',
    compile: action =>
      command({
        type: 'layer.clear',
        target: 'all',
        ...(action.transition === undefined
          ? {}
          : {transition: action.transition}),
      }),
  }),
  defineMacroAction({
    kind: 'clearLayer',
    compile: action => {
      if ('layer' in action) {
        return command({
          type: 'layer.clear',
          target: action.layer,
          ...(action.transition === undefined
            ? {}
            : {transition: action.transition}),
        });
      }
      return command({
        type: 'overlay.clear',
        target: {kind: 'prop', propId: action.prop},
        ...(action.transition === undefined
          ? {}
          : {transition: action.transition}),
      });
    },
  }),
  defineMacroAction({
    kind: 'media',
    compile: (action, {catalog}) => {
      const item = requireMacroTarget(
        catalog.media.items.find(item => item.id === action.media),
        'media',
        action.media,
      );
      return command({
        type: 'media.show',
        media: {mediaId: item.id, loop: mediaLoops(item)},
      });
    },
  }),
  defineMacroAction({
    kind: 'prop',
    compile: (action, {props}) => {
      const on =
        action.mode === 'toggle'
          ? !props.has(action.prop)
          : action.mode === 'on';
      return command({type: 'prop.set', propId: action.prop, on});
    },
  }),
  defineMacroAction({
    kind: 'message',
    compile: (action, context) => {
      const template = requireMacroTarget(
        context.catalog.messages.templates.find(
          item => item.id === action.template,
        ),
        'message-template',
        action.template,
      );
      return command({
        type: 'message.send',
        templateId: template.id,
        text: fillMessageText(template, action.values),
        targets: action.targets,
        duration: action.duration,
      });
    },
  }),
  defineMacroAction({
    kind: 'audio',
    compile: action => {
      if (action.operation === 'play') {
        return command({
          type: 'audio.play',
          source: {kind: 'media', mediaId: action.media},
        });
      }
      return action.operation === 'fadeOut'
        ? command({type: 'audio.fadeOut'})
        : command({type: 'layer.clear', target: 'audio'});
    },
  }),
  defineMacroAction({
    kind: 'audioPlaylist',
    compile: (action, {catalog}) => {
      const playlist = requireMacroTarget(
        catalog.media.audioPlaylists.find(item => item.id === action.playlist),
        'audio-playlist',
        action.playlist,
      );
      if (playlist.items.length === 0) {
        throw new Error('Audio playlist is empty');
      }
      return command({
        type: 'audio.play',
        source: {kind: 'playlist', playlistId: action.playlist, position: 0},
      });
    },
  }),
  defineMacroAction({
    kind: 'timer',
    compile: action => {
      return command({
        type: `timer.${action.operation}`,
        timerId: action.timer,
      });
    },
  }),
  defineMacroAction({
    kind: 'macro',
    compile: action => ({kind: 'macro', macroId: action.macro}),
  }),
];

/** The registry of {@link macroActionHandlers}. */
export const macroActions = new MacroActionRegistry(macroActionHandlers);
