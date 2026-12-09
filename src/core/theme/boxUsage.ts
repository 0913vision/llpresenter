import {parseScreenId, type ScreenId} from '@core/schema/common/ids';
import {SCREEN_KIND_ORDER, type Screen} from '@core/schema/screens/screens';
import type {ScreenKind, ThemeFile} from '@core/schema/screens/theme';
import {templateTokens} from './template';
import {resolveThemeScreen} from './themes';

type ScreenInfo = Pick<Screen, 'id' | 'kind'>;
type ScreenBoxes = ReadonlyMap<ScreenKind | ScreenId, readonly string[]>;

function boxesOn(
  theme: ThemeFile,
  screen: Parameters<typeof resolveThemeScreen>[1],
): readonly string[] {
  const layout = resolveThemeScreen(theme, screen)?.layout;
  if (layout === undefined) return [];
  const tokens = templateTokens(
    layout.elements.flatMap(element =>
      element.kind === 'text'
        ? [...element.content, ...(element.empty?.content ?? [])]
        : [],
    ),
  );
  return theme.boxes.map(box => box.name).filter(name => tokens.has(name));
}

/** The boxes named by each primary layout and each additional screen layout. */
export function shownThemeBoxes(
  theme: ThemeFile,
  screens: readonly ScreenInfo[],
): ScreenBoxes {
  const shown = new Map<ScreenKind | ScreenId, readonly string[]>(
    SCREEN_KIND_ORDER.map(kind => [kind, boxesOn(theme, {kind})]),
  );
  for (const key of Object.keys(theme.others ?? {})) {
    const parsed = parseScreenId(key);
    if (!parsed.ok) continue;
    const id = parsed.value;
    const screen = screens.find(entry => entry.id === id);
    shown.set(id, boxesOn(theme, screen ?? {id}));
  }
  return shown;
}

/** The retained boxes each screen no longer shows after replacing its theme. */
export function lostThemeBoxes(
  before: ThemeFile,
  after: ThemeFile,
  screens: readonly ScreenInfo[],
): ScreenBoxes {
  const was = shownThemeBoxes(before, screens);
  const now = shownThemeBoxes(after, screens);
  const retained = new Set(after.boxes.map(box => box.name));
  const lost = new Map<ScreenKind | ScreenId, readonly string[]>();
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const kind = screens.find(screen => screen.id === key)?.kind;
    const names =
      was.get(key) ?? (kind === undefined ? [] : (was.get(kind) ?? []));
    const stillShown =
      now.get(key) ?? (kind === undefined ? [] : (now.get(kind) ?? []));
    const missing = names.filter(
      name => retained.has(name) && !stillShown.includes(name),
    );
    if (missing.length > 0) lost.set(key, missing);
  }
  return lost;
}
