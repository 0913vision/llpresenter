import {useRef, useState} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {useOrderAddReason} from '@renderer/session/service/orderReasons';
import {orderFailureNotice} from '@renderer/session/service/serviceProblem';
import type {Notice} from '@renderer/ui/popups/notices';
import type {LibraryApi} from './useLibrary';
import {useShow} from '@renderer/session/show/showStore';
import {insertSelectedSong} from '@renderer/session/service/insertIntoOrder';
import {useAlive} from '@renderer/ui/useAlive';

/**
 * Adds songs of the library to the open service and reports a failure with
 * `onProblem`.
 */
export function useLibraryServices(
  api: LibraryApi,
  onProblem: (notice: Notice) => void,
) {
  const addReason = useOrderAddReason();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  // NOTE(0913vision): A failure is reported even after the library is gone,
  // because the handler is the app's and the write was not undone.
  const active = useAlive();

  const append = async (song: SongId): Promise<void> => {
    const current = useShow.getState();
    if (pending.current || current.serviceId === null || current.readOnly) {
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const result = await insertSelectedSong(api, song, onProblem);
      if (!result.ok) {
        onProblem(
          orderFailureNotice(
            'library:append',
            result.error,
            '예배 순서에 항목을 추가하지 못했습니다.',
          ),
        );
      }
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  const disabledReason =
    addReason ?? (busy ? '예배 순서에 추가하는 중' : undefined);
  return {disabledReason, busy, append};
}
