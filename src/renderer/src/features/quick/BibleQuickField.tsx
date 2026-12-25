import {
  defaultTranslationOf,
  QUICK_BIBLE_TRANSITION,
  type ReferencePart,
  showsTranslationName,
} from '@core/bible';
import type {RecentPassage} from '@core/schema/bible/bible';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {DEFAULT_BIBLE_ID, type TranslationId} from '@core/schema/common/ids';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type RefObject,
} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {useApiSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {logFailure} from '@renderer/platform/logFailure';
import type {BibleDisplay} from '@renderer/session/show/bibleSource';
import {useLive} from '@renderer/session/live';
import {
  beginQuickPassage,
  finishQuickPassage,
} from '@renderer/session/show/quickReturn';
import {selectTile} from '@renderer/session/show/show';
import {
  bibleSourceFor,
  isBibleSource,
} from '@renderer/session/show/showLibrary';
import {useCommittedShownItem} from '@renderer/session/show/shownItem';
import {
  beginOutputRequest,
  isOutputRequestCurrent,
} from '@renderer/session/show/showOutput';
import {useAlive} from '@renderer/ui/useAlive';
import {
  openBiblePassage,
  preparePassage,
  showBiblePassage,
} from '../bible/passageActions';
import {pendingPassagePictures} from '../bible/passagePreviewPictures';
import {focusPart} from '../bible/reference/referenceForm';
import {BibleReferenceField} from '../bible/reference/BibleReferenceField';
import {BibleTranslationMenu} from '../bible/reference/BibleTranslationMenu';
import {useAvailableBibleTranslations} from '@renderer/platform/documents/useAvailableBibleTranslations';
import {PassageDialog} from '../bible/finder/PassageDialog';
import {useBibleDisplayDefaults} from './useBibleDisplayDefaults';
import {focusSlideGrid} from '../presentation/focusSlideGrid';
import {firstVerseOf, followQuickEdit, quickDisplay} from './quickPassage';
import {usePassageFinder} from './usePassageFinder';
import {useQuickTranslation} from './quickTranslation';
import {useQuickPassageInput} from './useQuickPassageInput';
import {useShow} from '@renderer/session/show/showStore';

/**
 * Puts the keyboard on the slide grid once the item a passage opened is the
 * one the grid shows.
 */
function useGridFocusAfterShow(recheck: boolean) {
  const committed = useCommittedShownItem();
  const waiting = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (waiting.current !== null && waiting.current === committed) {
      waiting.current = null;
      focusSlideGrid();
    }
  }, [committed, recheck]);
  return {
    after: (itemId: string | null): void => {
      if (itemId === committed) {
        focusSlideGrid();
        return;
      }
      waiting.current = itemId;
    },
    cancel: (): void => {
      waiting.current = null;
    },
  };
}

/**
 * Starts the quick field over, empty, when the operator opens another item
 * than a passage; leaving a passage preview open keeps what was typed.
 */
function useFieldSession(
  input: ReturnType<typeof useQuickPassageInput>,
  root: RefObject<HTMLDivElement | null>,
) {
  const [session, setSession] = useState(0);
  const [range, setRange] = useState<BibleLookupPassage | null>(null);
  const latestRange = useRef<BibleLookupPassage | null>(null);
  const pendingEndFocus = useRef<BibleLookupPassage | null>(null);
  const restorePart = useRef<ReferencePart | undefined>(undefined);
  const submittedPart = useEffectEvent(input.submittedPart);
  const restoreInput = useEffectEvent(input.afterSubmit);
  useLayoutEffect(() => {
    const part = restorePart.current;
    restorePart.current = undefined;
    if (part === undefined) return;
    focusPart(root.current, part);
    restoreInput();
  }, [session, root]);
  const restart = (): void => {
    pendingEndFocus.current = null;
    restorePart.current = undefined;
    latestRange.current = null;
    setRange(null);
    setSession(value => value + 1);
  };
  useEffect(
    () =>
      useShow.subscribe((next, previous) => {
        const open = bibleSourceFor(next, next.openItemId);
        const before = bibleSourceFor(previous, previous.openItemId);
        const changedRange =
          open?.enteredRef !== undefined &&
          before !== null &&
          open.passage.ref !== before.passage.ref;
        const keyboardRequest =
          open?.quickKeyboardRef !== undefined &&
          (open.quickKeyboardRef !== before?.quickKeyboardRef ||
            (open.focusQuickEnd && open.id !== before.id));
        const part = submittedPart();
        if (open && (changedRange || (keyboardRequest && part === undefined))) {
          // NOTE(0913vision): A new session starts with the grid range and empty typing history.
          restorePart.current = part;
          setSession(value => value + 1);
          pendingEndFocus.current = open.focusQuickEnd ? open.passage : null;
          latestRange.current = open.passage;
          setRange(open.passage);
        }
        const cancelledPreview =
          next.openItemId === null &&
          isBibleSource(previous, previous.openItemId);
        if (
          !cancelledPreview &&
          next.openItemId !== previous.openItemId &&
          !isBibleSource(next, next.openItemId)
        ) {
          restart();
        }
      }),
    [],
  );
  return {
    session,
    takeEndFocus: (): boolean => {
      if (!range || pendingEndFocus.current !== range) return false;
      pendingEndFocus.current = null;
      return true;
    },
    cancelEndFocus: (): void => {
      pendingEndFocus.current = null;
    },
    range,
    restart,
    isCurrentRange: () => latestRange.current === range,
  };
}

/**
 * Cuts a passage typed whole into slides while the window is idle, as soon as
 * its lookup is back, so Enter only has to put it out.
 */
function usePrepareAhead(
  displayFor: (passage: BibleLookupPassage) => BibleDisplay | null,
) {
  const pending = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (pending.current !== null) cancelIdleCallback(pending.current);
    },
    [],
  );
  return (passage: BibleLookupPassage): void => {
    if (pending.current !== null) cancelIdleCallback(pending.current);
    pending.current = null;
    const display = displayFor(passage);
    if (display === null) return;
    const options = {...display, transition: QUICK_BIBLE_TRANSITION};
    pending.current = requestIdleCallback(
      () => {
        pending.current = null;
        preparePassage(passage, options);
      },
      {timeout: 250},
    );
  };
}

/** The quick-panel mount; previewing never writes output or recent history. */
export function BibleQuickField({
  api,
  selectionVersion = 0,
  onIntent,
}: {
  readonly api: LlpApi;
  readonly selectionVersion?: number;
  readonly onIntent?: (() => void) | undefined;
}): JSX.Element {
  const mounted = useAlive();
  const display = useBibleDisplayDefaults(api.preferences);
  const document = useApiSettingsDocument({
    api,
    name: 'bible',
    title: '성경',
    onProblem: undefined,
  });
  const {translations: available} = useAvailableBibleTranslations(
    api.bible,
    document?.value.translations,
  );
  const translations = available ?? [];
  const [selected, setSelected] = useState<TranslationId>();
  const currentTranslation =
    display === null || document === null
      ? undefined
      : (selected ??
        defaultTranslationOf(document.value.translations) ??
        DEFAULT_BIBLE_ID);
  /** How a new passage shows: the 절 번호 of 환경설정, and its translation name unless it is the 기본 역본. */
  const displayFor = (passage: BibleLookupPassage): BibleDisplay | null =>
    display === null
      ? null
      : {
          ...display,
          translationName: showsTranslationName(
            passage.translation,
            document?.value.translations ?? [],
          ),
        };
  const [finderOpen, setFinderOpen] = useState(false);
  const inputRoot = useRef<HTMLDivElement>(null);
  const input = useQuickPassageInput(finderOpen, inputRoot);
  const field = useFieldSession(input, inputRoot);
  const gridFocus = useGridFocusAfterShow(finderOpen);
  const finder = usePassageFinder({
    open: finderOpen,
    setOpen: setFinderOpen,
    onClose: gridFocus.cancel,
  });
  const keyboardRange = field.range;
  const prepareAhead = usePrepareAhead(displayFor);

  /** The operator starts something new: earlier output requests give way. */
  const intent = (): void => {
    beginOutputRequest();
    gridFocus.cancel();
    onIntent?.();
  };

  /**
   * Puts a passage out. A passage that the open preview already shows is put
   * out as it is cut there, starting at the verse the operator asked for.
   */
  const show = (
    passage: BibleLookupPassage,
    {reusePreview = true}: {readonly reusePreview?: boolean} = {},
  ): void => {
    const own = displayFor(passage);
    if (own === null) return;
    const keepsInput = reusePreview && input.afterSubmit();
    const view = useShow.getState();
    const prepared = bibleSourceFor(view, view.openItemId);
    const expanded =
      reusePreview &&
      prepared?.enteredRef === passage.ref &&
      (prepared.enteredTranslation ?? prepared.passage.translation) ===
        passage.translation;
    const samePassage =
      prepared?.passage.ref === passage.ref &&
      prepared.passage.translation === passage.translation;
    beginQuickPassage();
    // NOTE(0913vision): An entered passage starts at its first verse, also
    // when it is the live one typed again.
    if (prepared !== null) selectTile(firstVerseOf(prepared, passage));
    showBiblePassage(
      expanded ? prepared.passage : passage,
      quickDisplay({
        ...(expanded || samePassage ? prepared : own),
        source: finderOpen ? 'quick-bible-finder' : 'quick-bible',
      }),
    );
    setFinderOpen(false);
    finishQuickPassage();
    if (!keepsInput) gridFocus.after(useShow.getState().openItemId);
  };

  /** Puts a recent passage out, unless something newer came first. */
  const pick = async (recent: RecentPassage): Promise<void> => {
    if (display === null) return;
    onIntent?.();
    field.restart();
    const request = beginOutputRequest();
    const version = useLive.getState().commandVersion;
    const fromFinder = finderOpen;
    const finderAtStart = finder.generation();
    try {
      const reply = await api.bible.lookup({
        input: recent.ref,
        translation: recent.translation,
      });
      const stillWanted =
        mounted.current &&
        (!fromFinder || finder.generation() === finderAtStart) &&
        isOutputRequestCurrent(request, version);
      if (stillWanted && reply.result.ok) {
        show(reply.result.value, {reusePreview: false});
      }
    } catch (error) {
      console.error('Could not read recent Bible passage', error);
    }
  };

  const inlineTranslation =
    selected ?? keyboardRange?.translation ?? currentTranslation;
  useLayoutEffect(() => {
    useQuickTranslation.setState({
      selected: finderOpen ? currentTranslation : inlineTranslation,
    });
  }, [finderOpen, currentTranslation, inlineTranslation]);
  if (finderOpen) {
    return (
      <PassageDialog
        api={api.bible}
        translation={currentTranslation}
        translations={translations}
        recents={document?.value.recents ?? []}
        action="띄우기"
        onClose={finder.close}
        onSubmit={passage => show(passage)}
        onAhead={prepareAhead}
        onPick={recent => {
          pick(recent).catch((error: unknown) => console.error(error));
        }}
        onIntent={intent}
        onTranslationChange={setSelected}
        onKeyDownCapture={finder.focusOnOwnKey}
      />
    );
  }

  return (
    <BibleReferenceField
      ref={inputRoot}
      keepInputOnSubmit
      scopedTypingHistory
      onBlurCapture={input.onBlurCapture}
      onKeyDownCapture={input.onKeyDownCapture}
      key={`${selectionVersion}:${field.session}`}
      api={api.bible}
      initialRef={keyboardRange?.ref}
      translation={inlineTranslation}
      translationPicker={
        translations.length > 0 ? (
          <BibleTranslationMenu
            translations={translations}
            value={inlineTranslation}
            onChange={id => {
              intent();
              setSelected(id);
            }}
          />
        ) : null
      }
      recents={[]}
      onReady={passage => {
        if (passage && field.takeEndFocus()) {
          focusPart(inputRoot.current, 'end');
        }
      }}
      onIntent={() => {
        field.cancelEndFocus();
        intent();
      }}
      onEdit={equivalent =>
        followQuickEdit(
          equivalent,
          equivalent === null ? null : displayFor(equivalent),
        )
      }
      onPreview={passage => {
        // NOTE(0913vision): The source can grow by a verse before React
        // replaces the field that was still previewing the old range.
        if (!field.isCurrentRange()) return;
        const view = useShow.getState();
        const source = bibleSourceFor(view, view.openItemId);
        if (
          source?.passage.translation === passage.translation &&
          (source.passage.ref === passage.ref ||
            source.quickKeyboardRef === passage.ref)
        ) {
          return;
        }
        const shown = displayFor(passage);
        if (shown === null) return;
        const liveId = useLive.getState().state?.layers.slide?.itemId;
        const previewBesideLive =
          input.owns() &&
          source !== null &&
          source.id === liveId &&
          (source.passage.ref !== passage.ref ||
            source.passage.translation !== passage.translation);
        const open = (): void => {
          openBiblePassage(passage, quickDisplay(shown), {
            before: previewBesideLive ? null : undefined,
          });
        };
        const pictures = pendingPassagePictures(api);
        if (pictures === undefined) {
          open();
          return;
        }
        const request = beginOutputRequest();
        const version = useLive.getState().commandVersion;
        pictures
          .then(() => {
            if (
              mounted.current &&
              field.isCurrentRange() &&
              isOutputRequestCurrent(request, version)
            ) {
              open();
            }
          })
          .catch((error: unknown) =>
            logFailure(api, 'Could not open the Bible preview', error),
          );
      }}
      onShow={passage => show(passage)}
    />
  );
}
