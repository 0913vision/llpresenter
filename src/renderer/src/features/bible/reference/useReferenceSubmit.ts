import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  type Ref,
  type RefObject,
} from 'react';
import {
  LOADING_CHAPTER,
  referenceFieldsState,
  type ReferencePart,
} from '@core/bible';
import type {
  BibleLookupPassage,
  BibleLookupReply,
} from '@core/schema/bible/bibleLookup';
import type {TranslationId} from '@core/schema/common/ids';
import {
  focusPart,
  fullReferenceCandidate,
  readReferenceFields,
} from './referenceForm';
import type {BookSuggestions} from './useBookSuggestions';
import {usePendingSubmit, type PendingSubmit} from './usePendingSubmit';
import type {ReferenceEntry} from './useReferenceEntry';
import type {ReferenceLookups} from './useReferenceLookups';

/**
 * Sends the passage of a reference form. A passage whose lookup is back goes
 * at once; one asked for while its lookup runs goes when it comes back; one
 * that can't be found marks the field it was sent from.
 */
export function useReferenceSubmit({
  root,
  entry,
  lookups,
  suggestions,
  hasTranslation,
  submissionDisabled,
  keepInputOnSubmit,
  submitRef,
  onSubmit,
  onIntent,
  onEdit,
}: {
  readonly root: RefObject<HTMLDivElement | null>;
  readonly entry: ReferenceEntry;
  readonly lookups: ReferenceLookups;
  readonly suggestions: BookSuggestions;
  /** Whether the form was given a translation to read. */
  readonly hasTranslation: boolean;
  /** Whether the form's owner sends nothing now. */
  readonly submissionDisabled: boolean;
  readonly keepInputOnSubmit: boolean;
  readonly submitRef: Ref<{submit: () => void}> | undefined;
  readonly onSubmit: (passage: BibleLookupPassage) => void;
  readonly onIntent: (() => void) | undefined;
  readonly onEdit:
    ((equivalent: BibleLookupPassage | null) => void) | undefined;
}) {
  const {fields, setFields, setBlocked, setRecent, translation} = entry;
  const {reply, passage, bounds, loadingBounds} = lookups;
  const waitingForBounds = useRef<{
    readonly part: ReferencePart;
    readonly translation: TranslationId;
  } | null>(null);

  const send = (sent: BibleLookupPassage, clampedEnd?: number): void => {
    if (clampedEnd !== undefined) {
      setFields(previous => ({...previous, end: String(clampedEnd)}));
    }
    suggestions.hide();
    onSubmit(sent);
  };
  const settle = (
    pending: PendingSubmit,
    result: BibleLookupReply['result'],
  ): void => {
    if (result.ok) send(result.value, pending.clampedEnd);
    else setBlocked(pending.part);
  };
  const pendingSubmit = usePendingSubmit({
    reply,
    input: lookups.input,
    translation,
    settle,
  });
  const forget = (): void => {
    waitingForBounds.current = null;
    pendingSubmit.forget();
  };

  /** Sends what the fields say, from the field that Enter was pressed in. */
  const submit = (part: ReferencePart): void => {
    if (!hasTranslation || submissionDisabled) return;
    if (lookups.chapterInput !== null && translation !== undefined) {
      const input = lookups.chapterInput;
      setRecent({ref: input, translation});
      pendingSubmit.wait({input, translation, clampedEnd: undefined, part});
      return;
    }
    // NOTE(0913vision): The last change can still be batched while the lookup
    // and its rendered result refer to the previous value.
    const current = readReferenceFields(root.current, fields);
    const currentState = referenceFieldsState(current, bounds);
    const input = entry.recent?.ref ?? currentState.input;
    const clampedEnd = current.end === '' ? undefined : currentState.clampedEnd;
    if (
      translation !== undefined &&
      loadingBounds &&
      currentState.errors.chapter === undefined &&
      currentState.errors.start === LOADING_CHAPTER &&
      currentState.errors.end === LOADING_CHAPTER
    ) {
      waitingForBounds.current = {part, translation};
    } else if (passage && reply?.input === input) {
      forget();
      send(passage, clampedEnd);
    } else if (
      translation !== undefined &&
      input !== '' &&
      reply?.input !== input
    ) {
      pendingSubmit.wait({input, translation, clampedEnd, part});
    } else {
      setBlocked(part);
    }
  };
  const submitWithBounds = useEffectEvent(submit);
  useEffect(() => {
    const waiting = waitingForBounds.current;
    if (waiting === null) return;
    if (waiting.translation !== translation || submissionDisabled) {
      waitingForBounds.current = null;
    } else if (!loadingBounds) {
      waitingForBounds.current = null;
      submitWithBounds(waiting.part);
    }
  }, [loadingBounds, submissionDisabled, translation]);

  /**
   * Takes a whole reference typed in the 책 field into the fields, and sends
   * it when asked to; else the caret moves on to where the operator goes on.
   *
   * @returns Whether the value was a whole reference.
   */
  const acceptFullReference = (value: string, submitNow: boolean): boolean => {
    const candidate = fullReferenceCandidate(value, bounds);
    if (candidate === null) return false;
    forget();
    const {reference, next, parsedState, input, invalidPart} = candidate;
    onIntent?.();
    onEdit?.(null);
    if (submitNow && keepInputOnSubmit && input && translation !== undefined) {
      suggestions.hide();
      setBlocked(null);
      const pending = {
        input,
        translation,
        clampedEnd: undefined,
        part: 'book' as const,
      };
      setRecent({ref: input, translation});
      const {ahead} = lookups;
      if (ahead?.input === input && ahead.translation === translation) {
        settle(pending, ahead.result);
      } else {
        pendingSubmit.wait(pending);
      }
      return true;
    }
    const waitForBounds =
      submitNow && loadingBounds && reference.verse !== null;
    setRecent(
      (reference.verse === null ||
        (submitNow && !waitForBounds && !parsedState.input)) &&
        input &&
        translation !== undefined
        ? {ref: input, translation}
        : null,
    );
    setFields(next);
    suggestions.hide();
    setBlocked(input ? null : invalidPart);
    if (submitNow && input && translation !== undefined) {
      if (waitForBounds) {
        waitingForBounds.current = {part: 'end', translation};
        return true;
      }
      const pending = {
        input,
        translation,
        clampedEnd: parsedState.clampedEnd,
        part: 'end' as const,
      };
      const {ahead} = lookups;
      if (ahead?.input === input && ahead.translation === translation) {
        settle(pending, ahead.result);
      } else {
        pendingSubmit.wait(pending);
      }
    } else {
      queueMicrotask(() =>
        focusPart(root.current, input ? 'end' : invalidPart),
      );
    }
    return true;
  };

  useImperativeHandle(submitRef, () => ({
    submit: () => {
      if (submissionDisabled) return;
      const book = readReferenceFields(root.current, fields).book;
      if (!acceptFullReference(book, true)) submit('book');
    },
  }));
  return {submit, acceptFullReference, forget};
}

/**
 * What useReferenceSubmit returns: the submit call, the one for a whole
 * reference typed in the 책 field, and the call that forgets a waiting submit.
 */
export type ReferenceSubmit = ReturnType<typeof useReferenceSubmit>;
