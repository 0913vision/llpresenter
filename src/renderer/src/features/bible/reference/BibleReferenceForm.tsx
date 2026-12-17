import {
  LOADING_CHAPTER,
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
import {useBookSuggestionHold, useBookSuggestions} from './useBookSuggestions';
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
  const suggestionHold = useBookSuggestionHold();
  const [composingBook, setComposingBook] = useState<string | null>(null);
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
      if (composingBook === null && !holdsPreview(passage)) {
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
    lookups.books,
    props.recents ?? [],
    props.translation,
  );
  const expanded =
    props.translation !== undefined && suggestions.open && items.length > 0;
  const visibleItems = suggestionHold.held ?? items;
  const visibleExpanded =
    props.translation !== undefined &&
    suggestions.open &&
    visibleItems.length > 0;
  // NOTE(0913vision): Korean input still composes "합" when Tab is pressed, so
  // the book is completed after the IME commits, as with a plain Tab.
  const tabAfterComposition = useRef(false);
  const onKeyDown = useReferenceKeyDown({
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
    edits.change(part, value, deleting ? 'delete' : 'insert');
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
          aria-expanded={visibleExpanded}
          aria-controls={visibleExpanded ? listId : undefined}
          aria-activedescendant={
            visibleExpanded &&
            visibleItems[suggestions.keyboardPointed] !== undefined
              ? `${listId}-${suggestions.keyboardPointed}`
              : undefined
          }
          maxLength={BIBLE_LOOKUP_LIMITS.input}
          value={composingBook ?? fields.book}
          onChange={(value, inputType) => {
            if (composingBook !== null) {
              setComposingBook(value);
              return;
            }
            suggestionHold.release();
            change('book', value, inputType);
          }}
          onKeyDown={event => {
            suggestionHold.release();
            onKeyDown('book', event);
          }}
          onFocus={suggestions.show}
          onBlur={() => {
            suggestionHold.release();
            suggestions.hide();
          }}
          onCompositionStart={event => {
            tabAfterComposition.current = false;
            suggestionHold.release();
            setComposingBook(event.currentTarget.value);
            submitting.forget();
            props.onIntent?.();
          }}
          onCompositionEnd={event => {
            const value = event.currentTarget.value;
            setComposingBook(null);
            if (tabAfterComposition.current) edits.advanceBook(value);
            else if (value !== fields.book) {
              suggestionHold.hold(visibleExpanded ? visibleItems : []);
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
      {visibleExpanded ? (
        <BibleSuggestions
          id={listId}
          anchor={bookAnchor}
          items={visibleItems}
          pointed={suggestions.keyboardPointed}
          onChoose={edits.chooseSuggestion}
          onClose={suggestions.hide}
        />
      ) : null}
    </div>
  );
}
