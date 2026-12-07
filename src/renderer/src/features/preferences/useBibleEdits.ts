import type {BibleFile, Translation} from '@core/schema/bible/bible';
import {withLiveBible} from '@core/bible';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import type {Notice} from '@renderer/ui/popups/notices';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {useQueuedWrites} from './useQueuedWrites';
import {useAvailableBibleTranslations} from '@renderer/platform/documents/useAvailableBibleTranslations';

const TITLE = '성경';
const SAVE_FAILURE: Notice = {
  key: 'preferences:bible-save',
  kind: 'warning',
  icon: 'warning',
  title: '기본 역본을 저장하지 못했습니다.',
  time: '',
};

/** What the 성경 page can read and change. */
export interface BibleEdits {
  /** The installed translations; null until the first read. */
  readonly translations: readonly Translation[] | null;
  readonly lockedReason: string | undefined;
  /** Makes one translation the default, and no other. */
  readonly makeDefault: (id: Translation['id']) => void;
}

/** The file with exactly one default: the translation of that id. */
export function withDefaultTranslation(
  stored: BibleFile,
  id: Translation['id'],
): BibleFile {
  const selected = withLiveBible(stored.translations).find(
    item => item.id === id,
  );
  if (!selected) return stored;
  const translations = stored.translations.some(item => item.id === id)
    ? stored.translations
    : [...stored.translations, selected];
  return {
    ...stored,
    translations: translations.map(translation =>
      translation.default === (translation.id === id)
        ? translation
        : {...translation, default: translation.id === id},
    ),
  };
}

/** Reads the installed translations and saves the default one at once. */
export function useBibleEdits(onProblem: (notice: Notice) => void): BibleEdits {
  const document = useSettingsDocument('bible', TITLE, onProblem);
  const {translations} = useAvailableBibleTranslations(
    window.llp?.bible,
    document?.value.translations,
  );
  const change = useQueuedWrites({
    document,
    send: (base, value) =>
      window.llp === undefined
        ? Promise.reject(new Error('The window has no api'))
        : window.llp.settings.edit({
            type: 'settings.update',
            name: 'bible',
            baseRevision: base.revision,
            value,
          }),
    failure: SAVE_FAILURE,
    onProblem,
  });
  return {
    translations,
    lockedReason:
      document?.access === 'readOnly' ? NEWER_FILE_REASON : undefined,
    makeDefault: id => {
      if (translations?.some(item => item.id === id)) {
        change(stored => withDefaultTranslation(stored, id));
      }
    },
  };
}
