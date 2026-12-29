import {useEffect, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import {logFailure} from '@renderer/platform/logFailure';

/** Follows the main process's window state, including native window closes. */
export function useNotesDetached() {
  const [detached, setDetached] = useState(false);
  useEffect(() => {
    const api = window.llp?.window;
    if (api === undefined) return;
    return followLatest(
      {read: api.notesDetached, subscribe: api.onNotesDetached},
      {
        apply: setDetached,
        failed: cause =>
          logFailure(
            window.llp,
            'Could not read the slide notes window state',
            cause,
          ),
      },
    );
  }, []);
  return {detached, showDockTarget: () => setDetached(true)};
}
