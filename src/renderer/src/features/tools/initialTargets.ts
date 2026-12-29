import type {TargetDefaults} from '@core/schema/app/preferences';
import {SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import type {ScreenKind} from '@core/schema/screens/theme';
import {useThemes} from '@renderer/platform/documents/themes';

interface TargetScreen<Id extends string> {
  readonly id: Id;
  readonly kind: ScreenKind;
}

/** Resolve the current selection once, when a creation dialog opens. */
export function initialTargets<Id extends string>(
  row: keyof TargetDefaults,
  screens: ReadonlyArray<TargetScreen<Id>>,
): Id[] {
  const kinds = useThemes.getState().targetDefaults[row];
  return screens
    .filter(screen => kinds.includes(screen.kind))
    .map(screen => screen.id);
}

/** Keep the all-screens sentinel for messages and actions, including future screens. */
export function initialMessageTargets<Id extends string>(
  row: 'message' | 'macro',
  screens: ReadonlyArray<TargetScreen<Id>>,
): Id[] | 'all' {
  return useThemes.getState().targetDefaults[row].length ===
    SCREEN_KIND_ORDER.length
    ? 'all'
    : initialTargets(row, screens);
}
