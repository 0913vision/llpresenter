import {useEffect} from 'react';
import {useLiveNotes} from './liveNotes';

/** Sends the separate notes window the current cue, even outside 진행. */
export function NotesDraftPublisher(): null {
  const {current} = useLiveNotes();
  useEffect(() => {
    window.llp?.window.setNotesDraft({current});
  }, [current]);
  return null;
}
