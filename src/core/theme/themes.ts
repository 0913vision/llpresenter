import type {ScreenId, ThemeId} from '@core/schema/common/ids';
import type {Slide} from '@core/schema/slides/slide';
import type {Screen} from '@core/schema/screens/screens';
import type {
  OwnThemeScreen,
  ScreenKind,
  SlidePurpose,
  ThemeFile,
} from '@core/schema/screens/theme';
import type {Themes} from '@core/schema/screens/themes';
import {BUILT_IN_THEMES} from './builtIn';
import {BUILT_IN_THEME_IDS} from './builtIn/ids';
import {sameJson} from '@core/common/sameJson';

type ThemeList = Pick<Themes, 'themes' | 'defaults'>;
type ThemeScreenTarget =
  | {readonly kind: ScreenKind; readonly id?: ScreenId}
  | {readonly id: ScreenId; readonly kind?: ScreenKind};

const builtIns = new Map(BUILT_IN_THEMES.map(theme => [theme.id, theme]));

/** The app's own form of a theme, or undefined for a theme the operator made. */
export function builtInTheme(id: ThemeId): ThemeFile | undefined {
  return builtIns.get(id);
}

/** Whether a theme of the app was changed by the operator. */
export function isEditedTheme(theme: ThemeFile): boolean {
  const own = builtIns.get(theme.id);
  return own !== undefined && !sameJson(own, theme);
}

/** A theme by its id. */
export function themeOf(
  list: ThemeList | null | undefined,
  id: ThemeId,
): ThemeFile | undefined {
  return list?.themes.find(theme => theme.id === id) ?? builtIns.get(id);
}

/** The theme a new slide of a purpose gets. */
export function themeFor(
  list: ThemeList | null | undefined,
  purpose: SlidePurpose,
): ThemeFile {
  const chosen = list?.defaults[purpose];
  const theme =
    (chosen === undefined ? undefined : themeOf(list, chosen)) ??
    themeOf(list, BUILT_IN_THEME_IDS[purpose]);
  if (theme === undefined) throw new Error(`No theme for ${purpose}`);
  return theme;
}

/** A slide whose theme may be gone. */
export type ThemedSlide = Pick<Slide, 'theme' | 'texts'>;

/**
 * The theme a slide is drawn with. When its own is gone, it is the first theme
 * of the app that has a box for each of its texts.
 */
export function themeOfSlide(
  list: ThemeList | null | undefined,
  {theme: id, texts}: ThemedSlide,
): ThemeFile {
  const own = themeOf(list, id);
  if (own !== undefined) return own;
  const names = Object.keys(texts);
  const fitting =
    names.length === 0
      ? undefined
      : BUILT_IN_THEMES.find(({boxes}) =>
          names.every(name => boxes.some(box => box.name === name)),
        );
  return themeFor(list, fitting?.purpose ?? 'blank');
}

/** What a screen draws of a theme; null when it shows nothing of it. */
export function themeScreenOf(
  theme: ThemeFile,
  screen: Pick<Screen, 'id' | 'kind'>,
): OwnThemeScreen | null {
  return resolveThemeScreen(theme, screen)?.layout ?? null;
}

/** Resolves a screen and records whether its link chain includes 청중. */
export function resolveThemeScreen(
  theme: ThemeFile,
  {id, kind}: ThemeScreenTarget,
): {
  readonly layout: OwnThemeScreen;
  readonly usesAudience: boolean;
  readonly source: Screen['id'] | Screen['kind'];
} | null {
  const custom = id === undefined ? undefined : theme.others?.[id];
  let layout = custom ?? (kind === undefined ? undefined : theme.screens[kind]);
  let source = custom === undefined ? kind : id;
  if (layout === undefined || source === undefined) return null;
  const seen = new Set(kind === undefined ? [] : [kind]);
  while (layout.mode === 'same') {
    if (seen.has(layout.as)) return null;
    seen.add(layout.as);
    source = layout.as;
    layout = theme.screens[layout.as];
  }
  return layout.mode === 'own'
    ? {layout, usesAudience: seen.has('audience'), source}
    : null;
}

/** Themes of a purpose, with built-in choices first in their default order. */
export function themesForPurpose(
  themes: readonly ThemeFile[],
  purpose: SlidePurpose,
): readonly ThemeFile[] {
  const ordered = [
    ...BUILT_IN_THEMES.map(
      theme => themes.find(entry => entry.id === theme.id) ?? theme,
    ),
    ...themes.filter(theme => !builtIns.has(theme.id)),
  ];
  return ordered.filter(theme => theme.purpose === purpose);
}
