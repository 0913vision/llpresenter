import type {Translation} from '@core/schema/bible/bible';
import type {TranslationId} from '@core/schema/common/ids';

/**
 * The 기본 역본 of 환경설정 \> 성경: the translation marked 기본, else the first
 * one listed; none when nothing is listed.
 */
export function defaultTranslationOf(
  translations: readonly Translation[],
): TranslationId | undefined {
  return (translations.find(item => item.default) ?? translations[0])?.id;
}

/**
 * Whether a new passage shows its translation name: every translation but the
 * 기본 역본 does. The operator can still turn the name on
 * or off for one passage.
 */
export function showsTranslationName(
  translation: TranslationId,
  translations: readonly Translation[],
): boolean {
  const base = defaultTranslationOf(translations);
  if (base === undefined || translation === base) return false;
  const text = translations.find(item => item.id === translation)?.name;
  return (
    text === undefined ||
    text !== translations.find(item => item.id === base)?.name
  );
}
