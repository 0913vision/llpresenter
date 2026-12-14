import {
  EMPTY_REFERENCE,
  type ReferenceFields,
  type VerseDirection,
} from '@core/bible';
import {withLiveInput} from '@renderer/session/live';
import {isInputMethodKey} from '@renderer/ui/keys/commandDispatcher';
import {isColumnDragActive} from '@renderer/ui/panels/columnDrag';
import {
  useEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {stepLiveQuickBible} from '../bible/adjacent/outputAdjacentBibleVerse';
import {readReferenceFields} from '../bible/reference/referenceForm';

interface FinderCaret {
  readonly part: string;
  readonly start: number;
  readonly end: number;
  readonly direction: HTMLInputElement['selectionDirection'];
}

function verseDirection(key: string): VerseDirection | undefined {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
      return 'previous';
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
    case ' ':
      return 'next';
    default:
      return undefined;
  }
}

/**
 * After Enter, the focused reference input owns typing and native caret
 * editing until it blurs. It borrows the verse keys while quick Bible is
 * live. The finder closes after Enter, so its draft and caret move to the
 * corresponding inline input after the modal releases focus.
 */
export function useQuickPassageInput(
  finderOpen: boolean,
  root: RefObject<HTMLDivElement | null>,
) {
  const owner = useRef<{
    field: HTMLInputElement;
    submittedValue: string;
  } | null>(null);
  const caret = useRef<FinderCaret | null>(null);
  const owns = (): boolean => owner.current?.field === document.activeElement;

  const claim = (field: HTMLInputElement): void => {
    owner.current = {field, submittedValue: field.value};
  };
  useEffect(() => {
    if (finderOpen || caret.current === null) return;
    const {part, start, end, direction} = caret.current;
    caret.current = null;
    const field = root.current?.querySelector<HTMLInputElement>(
      `[data-reference-part="${part}"]`,
    );
    if (!field) return;
    field.focus({preventScroll: true});
    field.setSelectionRange(start, end, direction ?? undefined);
    claim(field);
  }, [finderOpen, root]);
  useEffect(() => {
    const releaseOutside = (event: PointerEvent): void => {
      const field = owner.current?.field;
      if (!field || event.button !== 0 || !(event.target instanceof Node)) {
        return;
      }
      const choices = field.getAttribute('aria-controls');
      if (
        field.parentElement?.contains(event.target) ||
        (choices !== null &&
          document.getElementById(choices)?.contains(event.target))
      ) {
        return;
      }
      owner.current = null;
      field.blur();
    };
    document.addEventListener('pointerdown', releaseOutside, true);
    return () =>
      document.removeEventListener('pointerdown', releaseOutside, true);
  }, []);

  const afterSubmit = (
    transfer: (fields: ReferenceFields) => void,
  ): boolean => {
    const field = document.activeElement;
    if (!(field instanceof HTMLInputElement)) return false;
    const part = field.dataset.referencePart;
    if (part === undefined) return false;
    if (!finderOpen) {
      if (!root.current?.contains(field)) return false;
      claim(field);
      return true;
    }
    const form = field.closest<HTMLElement>('[role="group"]');
    if (
      form === null ||
      field.selectionStart === null ||
      field.selectionEnd === null
    ) {
      return false;
    }
    transfer(readReferenceFields(form, EMPTY_REFERENCE));
    caret.current = {
      part,
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection,
    };
    return true;
  };

  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>): void => {
    const current = owner.current;
    if (
      event.target !== current?.field ||
      !owns() ||
      event.defaultPrevented ||
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      isInputMethodKey(event.nativeEvent) ||
      isColumnDragActive()
    ) {
      return;
    }
    // NOTE(0913vision): A space can be part of a new full reference in Book.
    if (
      event.key === ' ' &&
      current.field.dataset.referencePart === 'book' &&
      current.field.value !== current.submittedValue
    ) {
      return;
    }
    const direction = verseDirection(event.key);
    if (
      direction === undefined ||
      !withLiveInput('key', () => stepLiveQuickBible(direction))
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  const onBlurCapture = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.target === owner.current?.field) owner.current = null;
  };
  return {
    owns,
    afterSubmit,
    onBlurCapture,
    onKeyDownCapture,
  };
}
