import type {ThemeFile} from '@core/schema/screens/theme';

/** Each independent screen contributes its own text and next-slide fonts. */
export function themeFonts(theme: ThemeFile): string[] {
  const fonts = new Set<string>();
  for (const screen of [
    ...Object.values(theme.screens),
    ...Object.values(theme.others ?? {}),
  ]) {
    if (screen.mode !== 'own') continue;
    for (const element of screen.elements) {
      if (element.kind === 'text' || element.kind === 'next') {
        fonts.add(element.style.font);
      }
    }
  }
  return [...fonts];
}
