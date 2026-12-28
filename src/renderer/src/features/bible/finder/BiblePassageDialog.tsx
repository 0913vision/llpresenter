import {readVerse} from '../adjacent/verseLookup';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type JSX,
  type ReactNode,
} from 'react';
import type {BibleLookupApi} from '@contracts/ipc/bible';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import type {RecentPassage} from '@core/schema/bible/bible';
import type {TranslationId} from '@core/schema/common/ids';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {PassageDialog} from './PassageDialog';
import {useAvailableBibleTranslations} from '@renderer/platform/documents/useAvailableBibleTranslations';

/** Resolves selected recent passages before handing them to the add flow. */
export function BiblePassageDialog({
  api,
  translation,
  limit,
  onChoose,
  onClose,
  focusEnd,
  initialRef,
  children,
  name,
  disabled = false,
  action = '추가',
  onReferenceEdit,
}: {
  readonly api: BibleLookupApi;
  readonly translation: TranslationId | undefined;
  readonly limit?: number | undefined;
  readonly onChoose: (passage: BibleLookupPassage) => void;
  readonly onClose: () => void;
  readonly focusEnd?: boolean | undefined;
  readonly initialRef?: string | undefined;
  readonly children?: ReactNode;
  readonly name?: string;
  readonly disabled?: boolean;
  readonly action?: string;
  readonly onReferenceEdit?: (() => void) | undefined;
}): JSX.Element {
  const document = useSettingsDocument('bible', '성경', undefined);
  const {translations} = useAvailableBibleTranslations(
    window.llp?.bible,
    document?.value.translations,
  );
  const generation = useRef(0);
  const current = useRef({onChoose, disabled, limit});
  useLayoutEffect(() => {
    current.current = {onChoose, disabled, limit};
  }, [onChoose, disabled, limit]);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  const choose = (value: BibleLookupPassage): void => {
    if (
      !current.current.disabled &&
      (current.current.limit === undefined ||
        value.verses.length <= current.current.limit)
    ) {
      current.current.onChoose(value);
    }
  };
  const pick = (value: RecentPassage): void => {
    onReferenceEdit?.();
    const request = ++generation.current;
    readVerse(
      () => api.lookup({input: value.ref, translation: value.translation}),
      () => generation.current === request,
    )
      .then(passage => {
        if (passage !== null && generation.current === request) choose(passage);
      })
      .catch((error: unknown) =>
        console.error('Could not choose a recent passage', error),
      );
  };
  return (
    <PassageDialog
      api={api}
      preparation
      onSubmitIntent={() => {
        generation.current += 1;
      }}
      translation={translation}
      translations={translations ?? []}
      recents={document?.value.recents ?? []}
      action={action}
      {...(name === undefined ? {} : {name})}
      focusEnd={focusEnd}
      initialRef={initialRef}
      disabled={disabled}
      onClose={() => {
        generation.current += 1;
        onClose();
      }}
      onSubmit={choose}
      onPick={pick}
      onIntent={() => {
        generation.current += 1;
        onReferenceEdit?.();
      }}
    >
      {children}
    </PassageDialog>
  );
}
