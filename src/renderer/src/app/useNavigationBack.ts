import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {
  closeSongDraft,
  openSongDraft,
  requestLeaveSong,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {useServiceSwitchGuard} from '@renderer/features/service/useServiceSwitchGuard';
import {logFailure} from '@renderer/platform/logFailure';
import {
  backPlace,
  takesBackKey,
  type NavigationPlace,
} from '@renderer/session/navigationHistory';
import {applyService} from '@renderer/session/show/show';
import {openLibrarySong} from '@renderer/session/show/showLibrary';
import {useShow} from '@renderer/session/show/showStore';
import {isTextField} from '@renderer/ui/keys/keyOwnership';
import {isColumnDragActive} from '@renderer/ui/panels/columnDrag';
import {modalStack} from '@renderer/ui/popups/modalStack';
import {selectPlace, usePlaceTargets} from './navigationPlaces';

type BackStep = NonNullable<ReturnType<typeof backPlace>>;

interface Destination {
  readonly step: BackStep;
  readonly apply: () => void;
  readonly service: ServiceEntry | undefined;
}

async function prepareSelection(
  api: LlpApi | undefined,
  place: NavigationPlace,
): Promise<(() => void) | null> {
  if (place.workspace === 'library') {
    const {songId} = place;
    if (songId === null) return closeSongDraft;
    if (songId === useSongDraft.getState().draft?.song.id) {
      return () => undefined;
    }
    const document = await api?.songs.get(songId);
    return document == null ? null : () => openSongDraft(document);
  }
  if (place.workspace !== 'screens' && place.sourceSong !== null) {
    const song = await api?.library.showSong({songId: place.sourceSong});
    return song == null ? null : () => openLibrarySong(song);
  }
  return () => undefined;
}

async function serviceContainsPlace(
  api: LlpApi | undefined,
  service: ServiceEntry,
  place: NavigationPlace,
): Promise<boolean> {
  const document = await api?.services.get(service.id);
  if (document == null) return false;
  if (place.workspace === 'library' || place.workspace === 'screens') {
    return true;
  }
  return [
    place.editItem,
    place.sourceSong === null ? place.itemId : null,
  ].every(
    id => id === null || document.service.order.some(item => item.id === id),
  );
}

interface BackOptions {
  readonly api: LlpApi | undefined;
  readonly history: readonly NavigationPlace[];
  readonly consume: (remaining: readonly NavigationPlace[]) => void;
  readonly beforeLeave: (
    workspace: NavigationPlace['workspace'],
    proceed: () => void,
  ) => void;
  readonly restore: (place: NavigationPlace, apply: () => void) => void;
}

/** Runs a Back step after its saved targets are found and its guards accept. */
export function useNavigationBack({
  api,
  history,
  consume,
  beforeLeave,
  restore,
}: BackOptions) {
  const {exists, services} = usePlaceTargets(api);
  const serviceGuard = useServiceSwitchGuard();
  const latest = useRef(history);
  useLayoutEffect(() => {
    latest.current = history;
  }, [history]);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const step = backPlace(history, exists);

  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    pending.current = true;
    setBusy(true);
    try {
      return await work();
    } catch (cause) {
      logFailure(api, 'Could not return to a previous workspace', cause);
      return undefined;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const commit = async (
    next: BackStep,
    apply: () => void,
    service: ServiceEntry | undefined,
  ): Promise<void> => {
    if (latest.current !== history) return;
    if (service !== undefined && api !== undefined) {
      const opened = await api.service.open({serviceId: service.id});
      if (!opened.ok) return;
      applyService(opened.value);
    }
    if (latest.current !== history) return;
    restore(next.place, () => {
      apply();
      selectPlace(next.place);
      consume(next.remaining);
    });
  };

  const askToReturn = ({step: next, apply, service}: Destination): void => {
    const {place} = next;
    const leaveSong = (): void => {
      const proceed = (): void => {
        run(() => commit(next, apply, service)).catch((cause: unknown) =>
          logFailure(api, 'Could not complete Back', cause),
        );
      };
      if (
        place.workspace === 'library' &&
        place.songId !== (useSongDraft.getState().draft?.song.id ?? null)
      ) {
        requestLeaveSong(proceed);
      } else proceed();
    };
    beforeLeave(place.workspace, () => {
      if (service === undefined) leaveSong();
      else serviceGuard.request({kind: 'open', name: service.name}, leaveSong);
    });
  };

  const findDestination = async (
    first: BackStep,
  ): Promise<Destination | null> => {
    for (
      let next: BackStep | null = first;
      next !== null;
      next = backPlace(next.remaining, exists)
    ) {
      const {place} = next;
      const sameService = useShow.getState().serviceId === place.serviceId;
      const service = sameService
        ? undefined
        : services.find(entry => entry.id === place.serviceId);
      if (!sameService && service === undefined) continue;
      if (
        service !== undefined &&
        !(await serviceContainsPlace(api, service, place))
      ) {
        continue;
      }
      const apply = await prepareSelection(api, place);
      if (latest.current !== history) return null;
      if (apply !== null) return {step: next, apply, service};
    }
    return null;
  };

  const back = (): void => {
    if (step === null || pending.current) return;
    run(() => findDestination(step))
      .then(destination => {
        if (latest.current !== history || destination === undefined) return;
        if (destination === null) consume([]);
        else askToReturn(destination);
      })
      .catch((cause: unknown) =>
        logFailure(api, 'Could not start Back', cause),
      );
  };

  useEffect(() => {
    const keyDown = (event: KeyboardEvent): void => {
      if (
        step === null ||
        pending.current ||
        modalStack.isOpen ||
        isColumnDragActive() ||
        !takesBackKey(event, isTextField(event))
      ) {
        return;
      }
      event.preventDefault();
      back();
    };
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  });

  return {
    backTarget: busy ? null : (step?.place.workspace ?? null),
    back,
    dialog: serviceGuard.dialog,
  };
}
