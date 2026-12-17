import {useState} from 'react';

/**
 * Whether the list under the 책 field is open and which row the keyboard
 * points at.
 */
export function useBookSuggestions() {
  const [open, setOpen] = useState(false);
  const [keyboardPointed, setKeyboardPointed] = useState(-1);
  return {
    open,
    keyboardPointed,
    show: (): void => setOpen(true),
    hide: (): void => {
      setKeyboardPointed(-1);
      setOpen(false);
    },
    /** Opens the list again for a changed book, with no row pointed. */
    restart: (): void => {
      setKeyboardPointed(-1);
      setOpen(true);
    },
    pointByKey: (index: number): void => {
      setOpen(true);
      setKeyboardPointed(index);
    },
  };
}

/**
 * What useBookSuggestions returns: whether the list is open, the row pointed
 * at, and the calls that open, point and close it.
 */
export type BookSuggestions = ReturnType<typeof useBookSuggestions>;
