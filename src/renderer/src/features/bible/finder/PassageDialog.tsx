import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {createPortal} from 'react-dom';
import type {BibleLookupApi} from '@contracts/ipc/bible';
import type {RecentPassage, Translation} from '@core/schema/bible/bible';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import type {TranslationId} from '@core/schema/common/ids';
import {recentPassages} from '@core/bible';
import {isComposingKey} from '@renderer/ui/fields/ime';
import {Icon} from '@renderer/ui/Icon';
import {Button} from '@renderer/ui/buttons/Button';
import {keepFocusInModal} from '@renderer/ui/popups/Dialog';
import {KeyCombo} from '@renderer/ui/keys/KeyCap';
import {layerContainer} from '@renderer/ui/popups/layers';
import {useModal} from '@renderer/ui/popups/useModal';
import {
  BibleReferenceForm,
  type BibleReferenceFormProps,
} from '../reference/BibleReferenceForm';
import {focusPart} from '../reference/referenceForm';
import {BibleTranslationMenu} from '../reference/BibleTranslationMenu';
import {recentListTakes} from './passageDialogKeys';
import {RecentPassages} from './RecentPassages';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import styles from './PassageDialog.module.css';

/** Some field of the reference has text in it. */
function hasTypedReference(surface: HTMLElement | null): boolean {
  return Array.from(
    surface?.querySelectorAll<HTMLInputElement>('[data-reference-part]') ?? [],
  ).some(field => field.value !== '');
}

function consume(event: KeyboardEvent<HTMLElement>): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * The foot of the dialog: in 준비, 취소 and the action; in 진행, the keys
 * that act (Enter) and move to the next field (Tab).
 */
function PassageDialogFooter({
  name,
  action,
  preparation,
  disabled,
  ready,
  submitCandidate,
  searching,
  onCancel,
  onSubmit,
}: {
  readonly name: string;
  readonly action: string;
  /** A lookup is on its way; the mark takes no room of its own. */
  readonly searching: boolean;
  readonly preparation: boolean;
  readonly disabled: boolean;
  /** A whole passage is looked up and can be acted on. */
  readonly ready: boolean;
  /** The typed reference can be acted on once it is looked up. */
  readonly submitCandidate: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: () => void;
}): JSX.Element {
  return (
    <footer className={styles.footer}>
      <span className={styles.title}>
        <Icon name="book" size={16} />
        {name}
        {searching ? <DelayedBusyMark label="검색 중" /> : null}
      </span>
      {preparation ? (
        <>
          <Button onClick={onCancel}>{'취소'}</Button>
          <Button
            variant="primary"
            disabled={disabled || (!ready && !submitCandidate)}
            onClick={onSubmit}
          >
            {action}
          </Button>
        </>
      ) : (
        <>
          <span aria-disabled={disabled || !ready}>
            {action}
            <KeyCombo keys={['Enter']} />
          </span>
          <span className={styles.next}>
            {'다음 칸'}
            <KeyCombo keys={['Tab']} />
          </span>
        </>
      )}
    </footer>
  );
}

/** The shared passage finder used by Show and preparation. */
export function PassageDialog({
  api,
  translation,
  translations,
  recents,
  action,
  onClose,
  onSubmit,
  onPick,
  onIntent,
  onKeyDownCapture,
  focusEnd,
  initialRef,
  children,
  name = '성경 구절',
  disabled = false,
  preparation = false,
  onSubmitIntent,
  onAhead,
  onTranslationChange,
}: {
  readonly api: BibleLookupApi;
  readonly translation: TranslationId | undefined;
  readonly translations: readonly Translation[];
  readonly recents: readonly RecentPassage[];
  readonly action: string;
  readonly focusEnd?: boolean | undefined;
  readonly initialRef?: string | undefined;
  readonly children?: ReactNode;
  readonly name?: string;
  readonly disabled?: boolean;
  readonly preparation?: boolean;
  readonly onSubmitIntent?: (() => void) | undefined;
  /** A whole reference typed in the 책 field, looked up before Enter. */
  readonly onAhead?: ((passage: BibleLookupPassage) => void) | undefined;
  readonly onTranslationChange?: ((id: TranslationId) => void) | undefined;
  readonly onClose: () => void;
  readonly onSubmit: BibleReferenceFormProps['onSubmit'];
  readonly onPick: (recent: RecentPassage) => void;
  readonly onIntent?: (() => void) | undefined;
  readonly onKeyDownCapture?:
    ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
}): JSX.Element {
  const surface = useRef<HTMLElement>(null);
  const pendingBookFocus = useRef(children === undefined && !focusEnd);
  const pendingEndFocus = useRef(focusEnd === true);
  const form = useRef<{submit: () => void}>(null);
  const submissionVersion = useRef(0);
  const formVersion = submissionVersion.current;
  const [searching, setSearching] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [ready, setReady] = useState<BibleLookupPassage | null>(null);
  const [submitCandidate, setSubmitCandidate] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [chosen, setChosen] = useState<TranslationId>();
  const requested = chosen ?? translation;
  /** A lookup or submit still on its way is for a passage no longer asked. */
  const dropPending = (): void => {
    submissionVersion.current += 1;
  };
  /** Empties the fields and the highlight, as for a new passage. */
  const restart = (): void => {
    dropPending();
    setSearching(false);
    setHighlight(-1);
    setResetKey(value => value + 1);
  };
  const close = (): void => {
    dropPending();
    onClose();
  };
  const keys = useModal({
    surface,
    onEscape: close,
    onEnter: undefined,
    initialFocus: 'text-field',
  });
  // NOTE(0913vision): The book is disabled until the translation arrives.
  // Focus it once after useModal records the opener, even if that takes
  // another render. Later translation changes leave focus where it is.
  useEffect(() => {
    if (!pendingBookFocus.current || requested === undefined) return;
    pendingBookFocus.current = false;
    focusPart(surface.current, 'book');
  }, [requested]);
  // NOTE(0913vision): Move to the end verse once the passage enables it.
  useEffect(() => {
    if (!pendingEndFocus.current || resetKey !== 0 || ready === null) return;
    pendingEndFocus.current = false;
    focusPart(surface.current, 'end');
  }, [resetKey, ready]);
  const entries = recentPassages(recents);
  const changeTranslation = (id: TranslationId): void => {
    if (id === requested) return;
    dropPending();
    setChosen(id);
    setReady(null);
    onTranslationChange?.(id);
    onIntent?.();
  };
  const pickRecent = (recent: RecentPassage): void => {
    if (disabled) return;
    restart();
    onPick(recent);
  };
  /** Esc with a typed reference empties the fields and starts over. */
  const startOver = (): void => {
    restart();
    onIntent?.();
  };
  /** The arrows walk the recent passages while the 책 field keeps focus. */
  const moveHighlight = (by: 1 | -1): void => {
    surface.current
      ?.querySelector<HTMLInputElement>('[data-reference-part="book"]')
      ?.focus();
    setHighlight(value =>
      Math.max(0, Math.min(entries.length - 1, value + by)),
    );
  };
  const capture = (event: KeyboardEvent<HTMLElement>): void => {
    onKeyDownCapture?.(event);
    const modified = event.altKey || event.ctrlKey || event.metaKey;
    if (
      event.defaultPrevented ||
      isComposingKey(event.nativeEvent) ||
      (event.target instanceof Element &&
        event.target.closest('[role="menu"], [aria-haspopup="menu"]') !==
          null) ||
      modified
    ) {
      return;
    }
    if (event.key === 'Escape') {
      consume(event);
      if (preparation) close();
      else if (hasTypedReference(surface.current)) startOver();
      else onClose();
      return;
    }
    // NOTE(0913vision): Typing anywhere ends a choice in the recent list.
    if (highlight >= 0 && event.key.length === 1) setHighlight(-1);
    if (searching || !recentListTakes(event)) return;
    const highlighted = highlight >= 0 ? entries[highlight] : undefined;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (entries.length === 0) return;
      consume(event);
      moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
    } else if (
      event.key === 'Enter' &&
      highlighted !== undefined &&
      !hasTypedReference(surface.current)
    ) {
      consume(event);
      pickRecent(highlighted);
    }
  };
  // NOTE(0913vision): The recent list stays while a lookup runs and the busy
  // mark sits in the footer, so the dialog keeps its size as keys are typed.
  return createPortal(
    <div className={styles.scrim} onMouseDown={keepFocusInModal}>
      <section
        ref={surface}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={name}
        onKeyDown={keys}
        onKeyDownCapture={capture}
        onCompositionStart={() => setHighlight(-1)}
      >
        {children}
        <div className={styles.header}>
          <BibleReferenceForm
            submitRef={form}
            submissionDisabled={preparation && disabled}
            key={resetKey}
            dialogMode
            keepInputOnSubmit={!preparation}
            includeSubmitBounds={!preparation}
            autoFocus={resetKey > 0 && children === undefined && !focusEnd}
            api={api}
            initialRef={resetKey === 0 ? initialRef : undefined}
            translation={requested}
            onIntent={() => {
              pendingEndFocus.current = false;
              setHighlight(-1);
              onIntent?.();
            }}
            onEscape={close}
            onPreview={() => undefined}
            onReady={setReady}
            onSearching={setSearching}
            onAhead={onAhead}
            onSubmitCandidate={setSubmitCandidate}
            onSubmit={(...submission) => {
              if (!disabled && submissionVersion.current === formVersion) {
                onSubmit(...submission);
              }
            }}
          />
          {translations.length > 0 ? (
            <div className={styles.accessory}>
              <BibleTranslationMenu
                translations={translations}
                value={requested}
                onChange={changeTranslation}
              />
            </div>
          ) : null}
        </div>
        <RecentPassages
          scope="dialog"
          disabled={disabled}
          recents={recents}
          translations={translations}
          translation={requested}
          onPick={pickRecent}
          highlight={highlight}
        />
        <PassageDialogFooter
          name={name}
          action={action}
          preparation={preparation}
          disabled={disabled}
          ready={ready !== null}
          submitCandidate={submitCandidate}
          searching={searching}
          onCancel={close}
          onSubmit={() => {
            onSubmitIntent?.();
            form.current?.submit();
          }}
        />
      </section>
    </div>,
    layerContainer('dialog'),
  );
}
