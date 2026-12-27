import {useLayoutEffect, useState, useSyncExternalStore} from 'react';

import {followLatest} from '@core/common/followLatest';
import {logFailure} from '@renderer/platform/logFailure';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('focus', onChange);
  window.addEventListener('blur', onChange);
  document.addEventListener('visibilitychange', onChange);
  return () => {
    window.removeEventListener('focus', onChange);
    window.removeEventListener('blur', onChange);
    document.removeEventListener('visibilitychange', onChange);
  };
}

/**
 * Whether this window is the active one, as Windows shows on a title bar: it
 * turns off while another window or a dialog of the system has the focus.
 */
export function useWindowActive(): boolean {
  const [shown, setShown] = useState(window.llp === undefined);
  useLayoutEffect(() => {
    const api = window.llp;
    if (api === undefined) return undefined;
    // NOTE(0913vision): Electron paints the hidden first frame with a visible
    // document. On reload, the native show event can precede the React mount.
    return followLatest(
      {read: api.window.visible, subscribe: api.window.onShown},
      {
        apply: setShown,
        failed: cause =>
          logFailure(api, 'Could not read window visibility', cause),
      },
    );
  }, []);
  const active = useSyncExternalStore(
    subscribe,
    () => document.visibilityState !== 'visible' || document.hasFocus(),
  );
  return !shown || active;
}
