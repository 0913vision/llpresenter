import {createContext, useContext} from 'react';
import {EMPTY_SLIDE_NOTES} from '@core/schema/app/slideNotes';

export const SlideNotesContext = createContext(EMPTY_SLIDE_NOTES);

/** Reads the cues shared by the docked panel and the detached portal. */
export function useSlideNotes() {
  return useContext(SlideNotesContext);
}
