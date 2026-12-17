import {
  findBibleBooks,
  LOADING_CHAPTER,
  type BibleBook,
  type ReferenceBounds,
  type ReferenceFields,
  type ReferencePart,
} from '@core/bible';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import type {BibleLookupApi} from '@contracts/ipc/bible';
import type {RecentPassage} from '@core/schema/bible/bible';
import {
  BIBLE_LOOKUP_LIMITS,
  type BibleLookupPassage,
} from '@core/schema/bible/bibleLookup';
import type {TranslationId} from '@core/schema/common/ids';
import {TextField} from '@renderer/ui/fields/TextField';
import {BibleSuggestions} from './BibleSuggestions';
import {useReferenceEdits} from './useReferenceEdits';
import {
  NUMBER_PARTS,
  REFERENCE_LABELS,
  fieldReason,
  focusPart,
  numberPlaceholder,
  referenceSuggestions,
} from './referenceForm';
import {focusBook, useReferenceKeyDown} from './useReferenceKeyDown';
import {useBookSuggestions} from './useBookSuggestions';
import {useReferenceEntry} from './useReferenceEntry';
import {
  useReferenceLookups,
  type ReferenceLookups,
} from './useReferenceLookups';
import {useReferenceSubmit} from './useReferenceSubmit';
import styles from './BibleReference.module.css';

export interface BibleReferenceFormProps {
  readonly submitRef?: Ref<{submit: () => void}> | undefined;
  readonly submissionDisabled?: boolean | undefined;
  readonly initialRef?: string | undefined;
  readonly initialFields?: ReferenceFields | undefined;
  readonly initialBounds?: ReferenceBounds | undefined;
  /** Keeps a complete reference in the book field when Enter submits it. */
  readonly keepInputOnSubmit?: boolean | undefined;
  /** Sends chapter bounds with the passage when a finder transfers the draft. */
  readonly includeSubmitBounds?: boolean | undefined;
  readonly dialogMode?: boolean;
  readonly overlayLabels?: boolean;
  readonly api: BibleLookupApi;
  readonly translation: TranslationId | undefined;
  readonly onPreview: (passage: BibleLookupPassage) => void;
  readonly onSubmit: (
    passage: BibleLookupPassage,
    bounds?: ReferenceBounds,
  ) => void;
  readonly onIntent?: (() => void) | undefined;
  readonly onEdit?:
    ((equivalent: BibleLookupPassage | null) => void) | undefined;
  readonly autoFocus?: boolean;
  /** Recent passages offered below the matching books. */
  readonly recents?: readonly RecentPassage[];
  readonly onSearching?: ((searching: boolean) => void) | undefined;
  readonly onReady?: (passage: BibleLookupPassage | null) => void;
  readonly onSubmitCandidate?: ((valid: boolean) => void) | undefined;
  /** A whole reference typed in the 책 field, looked up before Enter. */
  readonly onAhead?: ((passage: BibleLookupPassage) => void) | undefined;
  /** In a dialog, Esc dismisses the form after closing book suggestions. */
  readonly onEscape?: (() => void) | undefined;
}

/**
 * The 책 text the IME is composing and the books its list shows. The book
 * itself changes only when the IME commits, so the passage preview stays.
 */
interface ComposingBook {
  readonly text: string;
  readonly books: readonly BibleBook[];
}

/**
 * The list follows the syllable being composed. A half-typed syllable that
 * matches nothing, such as 맡 on the way to 마태, keeps the books before it.
 */
function composingBook(before: ComposingBook, text: string): ComposingBook {
  const books = findBibleBooks(text);
  return {text, books: books.length > 0 || text === '' ? books : before.books};
}

/** The 장, 절 or 끝 절 field of a reference. */
function NumberPartField({
  part,
  dialogMode,
  overlayLabels,
  placeholder,
  value,
  disabled,
  reason,
  showReason,
  onChange,
  onKeyDown,
}: {
  readonly part: (typeof NUMBER_PARTS)[number];
  readonly dialogMode: boolean;
  readonly overlayLabels: boolean;
  readonly placeholder: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly reason: string | undefined;
  readonly showReason: boolean;
  readonly onChange: (value: string, inputType?: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}): JSX.Element {
  return (
    <span className={dialogMode ? styles.argument : undefined} data-part={part}>
      <TextField
        size={overlayLabels ? 'md' : 'sm'}
        block
        affix={overlayLabels ? REFERENCE_LABELS[part] : undefined}
        inputMode="numeric"
        aria-label={REFERENCE_LABELS[part]}
        placeholder={placeholder}
        data-reference-part={part}
        maxLength={BIBLE_LOOKUP_LIMITS.input}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        disabled={disabled}
        invalid={reason !== undefined}
        invalidReason={reason}
        reasonBubble={showReason && reason !== LOADING_CHAPTER}
      />
    </span>
  );
}

/**
 * Moves the caret to 장 once the render that enables it is in.
 *
 * @returns The function that asks for the move.
 */
function useChapterFocus(root: RefObject<HTMLDivElement | null>): () => void {
  const [asked, setAsked] = useState(0);
  useLayoutEffect(() => {
    if (asked > 0) focusPart(root.current, 'chapter');
  }, [root, asked]);
  return () => setAsked(turn => turn + 1);
}

/** Tells the form's owner what it can send, in which translation. */
function useReferenceReports(
  props: BibleReferenceFormProps,
  lookups: ReferenceLookups,
): void {
  const {onSubmitCandidate, onReady, onSearching} = props;
  const {chapterInput, fullReference, passage} = lookups;
  const hasCandidate =
    chapterInput !== null ||
    (fullReference !== null && fullReference.input !== '');
  useEffect(
    () => onSubmitCandidate?.(hasCandidate),
    [onSubmitCandidate, hasCandidate],
  );
  useEffect(() => onReady?.(passage ?? null), [onReady, passage]);
  useEffect(
    () => onSearching?.(lookups.searching),
    [onSearching, lookups.searching],
  );
}

/** Shares book completion and endpoint validation across Show and Prep. */
export function BibleReferenceForm(
  props: BibleReferenceFormProps,
): JSX.Element {
  const dialogMode = props.dialogMode === true;
  const overlayLabels = props.overlayLabels === true;
  const root = useRef<HTMLDivElement>(null);
  const bookAnchor = useRef<HTMLDivElement>(null);
  const listId = useId();
  const moveToChapter = useChapterFocus(root);
  useEffect(() => {
    if (props.autoFocus && props.translation !== undefined) {
      focusBook(root.current);
    }
  }, [props.autoFocus, props.translation]);

  const entry = useReferenceEntry(
    props.initialFields ?? props.initialRef,
    props.translation,
  );
  const suggestions = useBookSuggestions();
  const [composing, setComposing] = useState<ComposingBook | null>(null);
  const [deletingPart, setDeletingPart] = useState<ReferencePart | null>(null);
  const previewEdit = useRef({deleting: false, replacingRange: false});
  const holdsPreview = (passage: BibleLookupPassage): boolean =>
    previewEdit.current.deleting ||
    (previewEdit.current.replacingRange && passage.verses.length === 1);
  const lookups = useReferenceLookups({
    api: props.api,
    entry,
    initialBounds: props.initialBounds,
    keyboardPointed: suggestions.keyboardPointed,
    onPreview: passage => {
      if (composing === null && !holdsPreview(passage)) {
        previewEdit.current.replacingRange = false;
        props.onPreview(passage);
      }
    },
    onAhead: props.onAhead,
  });
  useReferenceReports(props, lookups);
  const submitting = useReferenceSubmit({
    root,
    entry,
    lookups,
    suggestions,
    hasTranslation: props.translation !== undefined,
    submissionDisabled: props.submissionDisabled === true,
    keepInputOnSubmit: props.keepInputOnSubmit === true,
    submitRef: props.submitRef,
    onSubmit: passage => {
      previewEdit.current = {deleting: false, replacingRange: false};
      setDeletingPart(null);
      if (props.includeSubmitBounds) props.onSubmit(passage, lookups.bounds);
      else props.onSubmit(passage);
    },
    onIntent: props.onIntent,
    onEdit: props.onEdit,
  });
  const edits = useReferenceEdits({
    root,
    entry,
    lookups,
    suggestions,
    moveToChapter,
    forgetSubmit: submitting.forget,
    onIntent: props.onIntent,
    onEdit: equivalent =>
      props.onEdit?.(
        equivalent !== null && holdsPreview(equivalent) ? null : equivalent,
      ),
  });

  const items = referenceSuggestions(
    composing?.books ?? lookups.books,
    props.recents ?? [],
    props.translation,
  );
  const expanded =
    props.translation !== undefined && suggestions.open && items.length > 0;
  // NOTE(0913vision): Korean input still composes "합" when Tab is pressed, so
  // the book is completed after the IME commits, as with a plain Tab.
  const tabAfterComposition = useRef(false);
  // NOTE(0913vision): The Windows Korean IME splits one Tab press into the
  // composing keydown that completes the book and a plain Tab keydown that
  // then reaches 장, which would mark the empty 장 wrong. The press moves on
  // once; its keyup ends it.
  const imeTabPress = useRef(false);
  const referenceKeyDown = useReferenceKeyDown({
    root,
    entry,
    lookups,
    suggestions,
    items,
    expanded,
    edits,
    submitting,
    dialogMode,
    submissionDisabled: props.submissionDisabled === true,
    onEscape: props.onEscape,
    onTabWhileComposing: () => {
      tabAfterComposition.current = true;
    },
  });
  const onKeyDown = (
    part: ReferencePart,
    event: KeyboardEvent<HTMLInputElement>,
  ): void => {
    if (imeTabPress.current && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      return;
    }
    imeTabPress.current = false;
    referenceKeyDown(part, event);
  };
  const {fields} = entry;
  const change = (
    part: ReferencePart,
    value: string,
    inputType: string | undefined,
  ): void => {
    const deleting =
      props.keepInputOnSubmit === true &&
      (inputType?.startsWith('delete') === true ||
        (value === '' && fields[part] !== ''));
    previewEdit.current = {
      deleting,
      replacingRange:
        part !== 'book' &&
        (previewEdit.current.replacingRange || (deleting && fields.end !== '')),
    };
    setDeletingPart(deleting ? part : null);
    edits.change(part, value);
  };
  const reason = (part: ReferencePart): string | undefined => {
    const result = lookups.reply?.result;
    if (
      part === 'book' &&
      props.keepInputOnSubmit &&
      entry.blocked === 'book' &&
      lookups.fullReference !== null &&
      result?.ok === false
    ) {
      return result.error.message;
    }
    return fieldReason(part, {
      fields,
      bookFound: lookups.books.length > 0,
      lookup:
        lookups.reply?.result.ok === false
          ? lookups.reply.result.error
          : undefined,
      blocked: entry.blocked,
      errors: lookups.state.errors,
    });
  };

  return (
    <div
      ref={root}
      className={
        dialogMode
          ? `${styles.form} ${styles.headerRow} ${styles.dialogForm}`
          : styles.form
      }
      role="group"
      aria-label="성경 구절"
      onKeyUp={event => {
        if (event.key === 'Tab' || event.code === 'Tab') {
          imeTabPress.current = false;
        }
      }}
      onBlur={event => {
        if (
          props.keepInputOnSubmit ||
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          submitting.forget();
        }
      }}
    >
      <div
        ref={bookAnchor}
        className={
          dialogMode ? `${styles.book} ${styles.headerField}` : styles.book
        }
      >
        <TextField
          size={overlayLabels ? 'md' : 'sm'}
          block
          icon="book"
          affix={overlayLabels ? '책' : undefined}
          clearable={!dialogMode}
          autoFocus={props.autoFocus}
          aria-label="책"
          data-reference-part="book"
          placeholder={overlayLabels ? '' : '책'}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={
            expanded && items[suggestions.keyboardPointed] !== undefined
              ? `${listId}-${suggestions.keyboardPointed}`
              : undefined
          }
          maxLength={BIBLE_LOOKUP_LIMITS.input}
          value={composing?.text ?? fields.book}
          onChange={(value, inputType) => {
            if (composing === null) {
              change('book', value, inputType);
              return;
            }
            setComposing(composingBook(composing, value));
            suggestions.restart();
          }}
          onKeyDown={event => onKeyDown('book', event)}
          onFocus={suggestions.show}
          onBlur={suggestions.hide}
          onCompositionStart={event => {
            tabAfterComposition.current = false;
            imeTabPress.current = false;
            setComposing({
              text: event.currentTarget.value,
              books: lookups.books,
            });
            submitting.forget();
            props.onIntent?.();
          }}
          onCompositionEnd={event => {
            const value = event.currentTarget.value;
            setComposing(null);
            if (tabAfterComposition.current) {
              imeTabPress.current = true;
              edits.advanceBook(value);
            } else if (value !== fields.book) {
              change('book', value, undefined);
            }
            tabAfterComposition.current = false;
          }}
          disabled={props.translation === undefined}
          invalid={reason('book') !== undefined}
          invalidReason={reason('book')}
          reasonBubble={entry.blocked === 'book'}
        />
      </div>
      {NUMBER_PARTS.map(part => (
        <NumberPartField
          key={part}
          part={part}
          dialogMode={dialogMode}
          overlayLabels={overlayLabels}
          placeholder={numberPlaceholder(part, {
            dialogMode,
            overlayLabels,
            chapters:
              lookups.bounds?.chapterLimit ?? lookups.metadataBook?.chapters,
            chapter: lookups.chapterNumber,
            lastVerse: lookups.lastVerse,
            start: fields.start,
          })}
          value={fields[part]}
          disabled={
            props.translation === undefined || !lookups.state.enabled[part]
          }
          reason={reason(part)}
          showReason={deletingPart !== part || entry.blocked === part}
          onChange={(value, inputType) => change(part, value, inputType)}
          onKeyDown={event => onKeyDown(part, event)}
        />
      ))}
      {expanded ? (
        <BibleSuggestions
          id={listId}
          anchor={bookAnchor}
          items={items}
          pointed={suggestions.keyboardPointed}
          onChoose={edits.chooseSuggestion}
          onClose={suggestions.hide}
        />
      ) : null}
    </div>
  );
}
