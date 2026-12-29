import {useEffect, useRef, useState} from 'react';
import {NOTES_CHILD_NAME} from '@contracts/ipc/slideNotes';
import {mirrorNotesDocument} from './notesDocument';
import {installWindowTabCycle} from '../useWindowKeyboard';

/** The control owns the child document for the lifetime of its portal. */
export function useNotesDetached() {
  const [child, setChild] = useState<Window | null>(null);
  const [detached, setDetached] = useState(false);
  const [pinned, setPinned] = useState<boolean | null>(null);
  const active = useRef<(() => void) | null>(null);
  useEffect(() => {
    const api = window.llp?.window;
    const stopDock = api?.onSlideNotesRedock(() => setDetached(false));
    const stopPin = api?.onSlideNotesPin(setPinned);
    return () => {
      stopDock?.();
      stopPin?.();
      active.current?.();
    };
  }, []);
  const showDockTarget = (): boolean => {
    if (active.current) return false;
    const opened = window.open('about:blank', NOTES_CHILD_NAME);
    if (!opened) return false;
    const stop = mirrorNotesDocument(document, opened.document);
    const stopTabCycle = installWindowTabCycle(opened);
    const release = (): void => {
      stopTabCycle();
      stop();
      opened.removeEventListener('pagehide', closed);
      active.current = null;
    };
    const closed = (): void => {
      release();
      setDetached(false);
      setChild(null);
    };
    opened.addEventListener('pagehide', closed);
    active.current = () => {
      release();
      opened.close();
    };
    setPinned(null);
    setChild(opened);
    setDetached(true);
    return true;
  };
  return {detached, child, pinned, showDockTarget};
}
