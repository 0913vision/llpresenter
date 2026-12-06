import {useEffect, useState, type JSX, type ReactNode} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {
  EMPTY_SLIDE_NOTES,
  type NotesSnapshot,
} from '@core/schema/app/slideNotes';
import {useLive} from '@renderer/session/live';
import {notesOfLiveSlide} from '@renderer/session/show/show';
import {useShow} from '@renderer/session/show/showStore';
import {SlideNotesContext} from './slideNotesContext';

interface LiveCues {
  readonly itemId: string;
  readonly slideId: string;
  readonly notes: NotesSnapshot;
}

/** Shares the current cues between the docked panel and the detached window. */
export function SlideNotesProvider({
  children,
}: {
  readonly children: ReactNode;
}): JSX.Element {
  const slide = useLive(view => view.state?.layers.slide ?? null);
  const projected = useShow(useShallow(view => notesOfLiveSlide(view, slide)));
  const [last, setLast] = useState<LiveCues | null>(null);
  const sameSlide =
    last !== null &&
    last.itemId === slide?.itemId &&
    last.slideId === slide.slideId;

  // NOTE(0913vision): Browsing a second library song can replace the projection
  // while the first is still live. Keep its cues only for that live slide.
  if (
    slide !== null &&
    projected !== null &&
    (!sameSlide || last.notes !== projected)
  ) {
    setLast({itemId: slide.itemId, slideId: slide.slideId, notes: projected});
  } else if (last !== null && !sameSlide) {
    setLast(null);
  }

  const notes = projected ?? (sameSlide ? last.notes : EMPTY_SLIDE_NOTES);
  const {current, next} = notes;
  useEffect(() => {
    window.llp?.window.setSlideNotes({current, next});
  }, [current, next]);
  return <SlideNotesContext value={notes}>{children}</SlideNotesContext>;
}
