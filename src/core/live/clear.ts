import {
  type ClearTarget,
  hasAnyLayer,
  type LiveState,
} from '@core/schema/live/live';

/** Command IDs of the clear commands, as in `docs/spec/10-shortcuts-and-settings.md`. */
export type ClearCommandId =
  | 'clear.all'
  | 'clear.slide'
  | 'clear.media'
  | 'clear.prop'
  | 'clear.audio'
  | 'clear.message';

/**
 * One button of the 지우기 row: its command, what it clears, its label and its
 * icon.
 */
export interface ClearButtonSpec {
  readonly command: ClearCommandId;
  readonly target: ClearTarget;
  /** The one-word name on the button. */
  readonly label: string;
  /** The file name of the icon in `ui/icons/`. */
  readonly icon: string;
}

/** The buttons of the 지우기 row, in the order of the design system. */
export const clearButtons: readonly ClearButtonSpec[] = [
  {
    command: 'clear.all',
    target: 'all',
    label: '모두',
    icon: 'layers',
  },
  {
    command: 'clear.slide',
    target: 'slide',
    label: '가사',
    icon: 'text',
  },
  {
    command: 'clear.media',
    target: 'media',
    label: '미디어',
    icon: 'image',
  },
  {
    command: 'clear.prop',
    target: 'prop',
    label: '그래픽',
    icon: 'prop',
  },
  {
    command: 'clear.audio',
    target: 'audio',
    label: '오디오',
    icon: 'audio',
  },
  {
    command: 'clear.message',
    target: 'message',
    label: '메시지',
    icon: 'msg',
  },
];

/** The one-word name of a layer on its 지우기 button. */
export function clearName(target: ClearTarget): string {
  return clearButtons.find(button => button.target === target)?.label ?? '';
}

/** Whether a live theme has pictures on any of its layouts. */
export function hasThemePictures({
  themeOutput,
}: Pick<LiveState, 'themeOutput'>): boolean {
  const theme = themeOutput?.theme;
  return (
    theme !== undefined &&
    [
      ...Object.values(theme.screens),
      ...Object.values(theme.others ?? {}),
    ].some(
      screen =>
        screen.mode === 'own' &&
        screen.elements.some(element => element.kind === 'picture'),
    )
  );
}

/** Whether a layer, or any layer for 모두, holds something to clear. */
export function hasSomethingToClear(
  state: Pick<
    LiveState,
    'layers' | 'stageMessage' | 'themeOutput' | 'themePicturesCleared' | 'item'
  >,
  target: ClearTarget,
): boolean {
  const {layers, stageMessage} = state;
  return (
    ((target === 'all' || target === 'media') &&
      !(state.item?.score && state.item.contentCleared) &&
      state.themePicturesCleared !== true &&
      hasThemePictures(state)) ||
    ((target === 'all' || target === 'message') && stageMessage != null) ||
    (target === 'all' ? hasAnyLayer(layers) : layers[target] !== null)
  );
}
