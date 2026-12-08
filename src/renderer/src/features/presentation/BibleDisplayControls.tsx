import {showsTranslationName} from '@core/bible';
import {useState, type JSX} from 'react';
import type {TranslationId} from '@core/schema/common/ids';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {CheckRow} from '@renderer/ui/choices/Checkbox';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {restyleBiblePassage} from '../bible/passageActions';
import {useAvailableBibleTranslations} from '@renderer/platform/documents/useAvailableBibleTranslations';
import {displayOf, usePassageSwap} from '../bible/adjacent/usePassageSwap';
import type {BibleSource} from '@renderer/session/show/bibleSource';
import styles from './BiblePanel.module.css';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';
import {PASSAGE_UNAVAILABLE} from '@renderer/platform/problemReasons';

/** Changes how the passage that is open shows, without changing defaults. */
export function BibleDisplayControls({
  source,
  onProblem,
}: {
  readonly source: BibleSource;
  /** Shows a translation that could not be loaded. */
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const api = window.llp;
  const [readFailed, setReadFailed] = useState(false);
  const document = useSettingsDocument('bible', '성경', () =>
    setReadFailed(true),
  );
  const {busy, problem, swap} = usePassageSwap(source);
  const {translations, failed} = useAvailableBibleTranslations(
    api?.bible,
    document?.value.translations,
  );
  const changeTranslation = async (
    translation: TranslationId,
  ): Promise<void> => {
    if (translation === source.passage.translation) return;
    await swap(
      async llp => {
        const reply = await withinLookupTimeout(() =>
          llp.bible.lookup({translation, input: source.passage.ref}),
        );
        if (!reply.result.ok) throw Error(reply.result.error.message);
        // NOTE(0913vision): Main reads another translation when this one's file
        // is missing; the passage would stay as it is without a word.
        if (reply.result.value.translation !== translation) {
          throw Error(`No file for the translation ${translation}`);
        }
        return reply.result.value;
      },
      {
        log: 'Could not change the Bible preview translation',
        problem: '역본을 불러오지 못했습니다.',
        report: problem =>
          onProblem(
            warningNotice('bible-panel:translation', problem, [
              translations?.find(item => item.id === translation)?.name ??
                translation,
            ]),
          ),
      },
      passage => {
        restyleBiblePassage(
          source,
          {
            ...displayOf(source),
            translationName: showsTranslationName(
              passage.translation,
              document?.value.translations ?? [],
            ),
          },
          passage,
        );
      },
    );
  };
  const reason = !api
    ? PASSAGE_UNAVAILABLE
    : busy
      ? '역본 불러오는 중'
      : translations === null
        ? readFailed || failed
          ? '역본을 불러오지 못했습니다.'
          : '역본 불러오는 중'
        : translations.length === 0
          ? '설치된 역본 없음'
          : problem;
  return (
    <div className={styles.options}>
      <div className={styles.translationGroup}>
        {api && (busy || (translations === null && !readFailed && !failed)) ? (
          <DelayedBusyMark label="역본 불러오는 중" />
        ) : null}
        <SelectMenu
          aria-label="역본"
          size="sm"
          className={styles.translation}
          value={source.passage.translation}
          valueText={
            translations?.find(item => item.id === source.passage.translation)
              ?.name ?? source.passage.translation
          }
          options={(translations ?? []).map(item => ({
            value: item.id,
            label: item.name,
          }))}
          disabled={
            !api || busy || translations === null || translations.length === 0
          }
          title={reason}
          onChange={translation => {
            changeTranslation(translation).catch((cause: unknown) =>
              console.error('Could not change the Bible preview', cause),
            );
          }}
        />
      </div>
      <CheckRow
        label="절 번호"
        checked={source.verseNumbers}
        disabled={!api || busy}
        onChange={verseNumbers => {
          restyleBiblePassage(source, {...displayOf(source), verseNumbers});
        }}
      />
      <CheckRow
        label="역본 이름"
        checked={source.translationName ?? false}
        disabled={!api || busy}
        onChange={translationName => {
          restyleBiblePassage(source, {...displayOf(source), translationName});
        }}
      />
    </div>
  );
}
