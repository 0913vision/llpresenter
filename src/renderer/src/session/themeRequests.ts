import {create} from 'zustand';
import type {ScreenId, ThemeId} from '@core/schema/common/ids';
import {workspaceJump} from './navigationHistory';

interface ThemePlace {
  readonly themeId: ThemeId;
  readonly screenId?: ScreenId | undefined;
}

/** The theme that the 테마 workspace opens next. */
export const useThemeRequest = create<{
  readonly theme: ThemePlace | null;
  readonly current: ThemePlace | null;
}>(() => ({
  theme: null,
  current: null,
}));

/** Asks the 테마 workspace to show a theme. */
export function openTheme(theme: ThemeId): void {
  workspaceJump('screens', () => requestTheme(theme));
}

/** Requests an editor selection without adding a new history entry. */
export function requestTheme(themeId: ThemeId, screenId?: ScreenId): void {
  useThemeRequest.setState({theme: {themeId, screenId}});
}

/** Takes the request, so the workspace answers it once. */
export function takeThemeRequest(): ThemePlace | null {
  const {theme} = useThemeRequest.getState();
  if (theme !== null) useThemeRequest.setState({theme: null});
  return theme;
}
