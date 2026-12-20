import {themesForPurpose} from '@core/theme';
import type {ThemeId} from '@core/schema/common/ids';
import type {ThemeFile} from '@core/schema/screens/theme';
import {menuAvailability, type MenuItem} from './menuModel';

/** The current theme, available themes and action for a media item. */
export interface MediaThemeChoice {
  readonly current: ThemeId;
  readonly themes: readonly ThemeFile[];
  readonly change: (theme: ThemeId) => void;
  readonly reason?: string | undefined;
}

/** The shared submenu for selecting a visual media item theme. */
export function mediaThemeRow({
  current,
  themes,
  change,
  reason,
}: MediaThemeChoice): MenuItem {
  return {
    kind: 'item',
    id: 'media-theme',
    label: '테마',
    ...menuAvailability(reason),
    submenu: themesForPurpose(themes, 'media').map(theme => ({
      kind: 'item',
      id: theme.id,
      label: theme.name,
      check: 'radio',
      checked: theme.id === current,
      onSelect: () => change(theme.id),
    })),
  };
}
