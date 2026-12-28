import {
  isKnownMacroAction,
  type Macro,
  type MacroAction,
} from '@core/schema/tools/macros';
import type {MacroTargetKind} from '@core/schema/tools/macroTargets';
import type {PropsFile} from '@core/schema/tools/props';
import type {MediaList} from '@core/schema/media/mediaList';
import {MAX_LIVE_BATCH_COMMANDS} from '@core/schema/live/liveCommand';

export const MACRO_DEPTH_LIMIT = 4;
interface NamedTarget {
  readonly id: string;
}
export interface MacroTargets {
  readonly props: Pick<PropsFile, 'props'>;
  readonly messages: {readonly templates: readonly NamedTarget[]};
  readonly screens: {readonly screens: readonly NamedTarget[]};
  readonly timers: {readonly timers: readonly NamedTarget[]};
  readonly macros: {readonly macros: readonly Macro[]};
  readonly media: MediaList;
}
export interface MissingMacroTarget {
  readonly kind: MacroTargetKind;
  readonly id: string;
}

function absent(
  items: readonly NamedTarget[],
  kind: MacroTargetKind,
  id: string,
): MissingMacroTarget | undefined {
  return items.some(item => item.id === id) ? undefined : {kind, id};
}

function missingAudio(
  media: MediaList,
  playlistId: string,
): MissingMacroTarget | undefined {
  const playlist = media.audioPlaylists.find(item => item.id === playlistId);
  if (!playlist) return {kind: 'audio-playlist', id: playlistId};
  const first = playlist.items[0];
  if (first === undefined) return undefined;
  const ids = new Set(playlist.items);
  return media.items.some(item => item.kind === 'audio' && ids.has(item.id))
    ? undefined
    : {kind: 'audio', id: first};
}

/** The first target that prevents this action from running, given the projected graphics. */
export function missingMacroTarget(
  action: MacroAction,
  catalog: MacroTargets,
  active: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): MissingMacroTarget | undefined {
  if (!isKnownMacroAction(action)) return undefined;
  const {media, props} = catalog;
  switch (action.kind) {
    case 'clearAll':
      return undefined;
    case 'clearLayer':
      return 'prop' in action
        ? absent(props.props, 'prop', action.prop)
        : undefined;
    case 'prop': {
      const prop = props.props.find(item => item.id === action.prop);
      if (!prop) return {kind: 'prop', id: action.prop};
      if (
        action.mode === 'off' ||
        active.has(action.prop) ||
        prop.content.kind !== 'image'
      ) {
        return undefined;
      }
      return absent(media.items, 'media', prop.content.media);
    }
    case 'message': {
      const missing = absent(
        catalog.messages.templates,
        'message-template',
        action.template,
      );
      if (missing || action.targets === 'all') return missing;
      for (const id of action.targets) {
        const screen = absent(catalog.screens.screens, 'screen', id);
        if (screen) return screen;
      }
      return undefined;
    }
    case 'media':
      return media.items.some(
        item => item.id === action.media && item.kind !== 'audio',
      )
        ? undefined
        : {kind: 'media', id: action.media};
    case 'audio':
      return action.operation !== 'play' ||
        media.items.some(
          item => item.id === action.media && item.kind === 'audio',
        )
        ? undefined
        : {kind: 'audio', id: action.media};
    case 'audioPlaylist':
      return missingAudio(media, action.playlist);
    case 'timer':
      return absent(catalog.timers.timers, 'timer', action.timer);
    case 'macro':
      return absent(catalog.macros.macros, 'macro', action.macro);
  }
}

function projectGraphics(action: MacroAction, active: Set<string>): void {
  if (!isKnownMacroAction(action)) return;
  if (
    action.kind === 'clearAll' ||
    (action.kind === 'clearLayer' &&
      'layer' in action &&
      action.layer === 'prop')
  ) {
    active.clear();
  }
  if (action.kind === 'clearLayer' && 'prop' in action) {
    active.delete(action.prop);
  }
  if (action.kind === 'prop') {
    if (
      action.mode === 'off' ||
      (action.mode === 'toggle' && active.has(action.prop))
    ) {
      active.delete(action.prop);
    } else active.add(action.prop);
  }
}

/** Missing kinds by top-level action, including the reachable actions of a called macro. */
export function macroTargetProblems(
  macro: Macro,
  catalog: MacroTargets,
  activeIds: readonly string[],
): ReadonlyArray<readonly MacroTargetKind[]> {
  const active = new Set(activeIds);
  let remaining = MAX_LIVE_BATCH_COMMANDS;
  function visit(
    action: MacroAction,
    chain: readonly string[],
    kinds: Set<MacroTargetKind>,
  ): void {
    if (remaining === 0) return;
    remaining--;
    const missing = missingMacroTarget(action, catalog, active);
    if (missing) {
      kinds.add(missing.kind);
      return;
    }
    projectGraphics(action, active);
    if (
      !isKnownMacroAction(action) ||
      action.kind !== 'macro' ||
      chain.includes(action.macro) ||
      chain.length >= MACRO_DEPTH_LIMIT
    ) {
      return;
    }
    const nested = catalog.macros.macros.find(item => item.id === action.macro);
    if (!nested) return;
    const next = [...chain, nested.id];
    for (const child of nested.actions) {
      if (remaining === 0) break;
      visit(child, next, kinds);
    }
  }
  return macro.actions.map(action => {
    const kinds = new Set<MacroTargetKind>();
    visit(action, [macro.id], kinds);
    return [...kinds];
  });
}
