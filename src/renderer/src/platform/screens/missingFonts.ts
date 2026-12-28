import type {FontCatalog, FontFamily} from '@core/schema/screens/fontCatalog';
const BUNDLED_NAMES = ['pretendard', 'pretendard variable'];
/** Normalizes family names for comparison without changing saved values. */
export function normalizeFontName(name: string): string {
  return name.trim().normalize('NFC').toLowerCase();
}

/** Identifies the bundled family by either supported name. */
export function isBundledFont(name: string): boolean {
  return BUNDLED_NAMES.includes(normalizeFontName(name));
}

function namesOf(family: FontFamily): readonly string[] {
  return [family.family, family.label, ...family.aliases].map(
    normalizeFontName,
  );
}

/** Matches localized names and aliases without rewriting the saved family. */
export function installedFamily(
  font: string,
  families: FontCatalog,
): FontFamily | undefined {
  return families.find(family =>
    namesOf(family).includes(normalizeFontName(font)),
  );
}

/** Only a verified catalog can establish that a family is missing. */
export function missingFonts(
  fonts: readonly string[],
  catalog: {readonly verified: boolean; readonly families: FontCatalog},
): string[] {
  if (!catalog.verified) return [];
  let installed = installedNames.get(catalog.families);
  if (!installed) {
    installed = new Set(catalog.families.flatMap(namesOf));
    installedNames.set(catalog.families, installed);
  }
  const missing = new Map<string, string>();
  for (const font of fonts) {
    const name = normalizeFontName(font);
    if (!isBundledFont(font) && !installed.has(name) && !missing.has(name)) {
      missing.set(name, font);
    }
  }
  return [...missing.values()];
}

const installedNames = new WeakMap<FontCatalog, ReadonlySet<string>>();
