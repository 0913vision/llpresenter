import {useEffect, useMemo, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {SongId} from '@core/schema/common/ids';
import {songSlidesOf} from '@core/schema/songs/song';
import {hasSlides} from '@core/schema/services/service';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import type {LlpApi} from '@contracts/ipc/api';
import {useThemes} from '@renderer/platform/documents/themes';
import {logFailure} from '@renderer/platform/logFailure';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {
  focusedSlide,
  openDeckAt,
  selectionOf,
} from '@renderer/features/slides/deckSelection';
import {useSongDraft} from '@renderer/features/songs/draft';
import type {NavigationPlace} from '@renderer/session/navigationHistory';
import {usePrepTarget} from '@renderer/session/prepTarget';
import {requestTheme, useThemeRequest} from '@renderer/session/themeRequests';
import {serviceItem} from '@renderer/session/service/openService';
import {
  isLibrarySource,
  tilesForView,
} from '@renderer/session/show/showLibrary';
import {useShow} from '@renderer/session/show/showStore';

/** Reads the IDs of the open editor and visible selection at the jump. */
export function capturePlace(workspace: Workspace): NavigationPlace {
  const view = useShow.getState();
  const {serviceId, openItemId, selectedTile} = view;
  if (workspace === 'library') {
    const song = useSongDraft.getState().draft?.song;
    const deck =
      song === undefined
        ? undefined
        : {id: song.id, slides: songSlidesOf(song)};
    return {
      workspace,
      serviceId,
      songId: song?.id ?? null,
      slideId:
        deck === undefined
          ? null
          : (focusedSlide(deck, selectionOf(deck))?.id ?? null),
    };
  }
  if (workspace === 'screens') {
    const {theme, current} = useThemeRequest.getState();
    const target = theme ?? current;
    return {
      workspace,
      serviceId,
      themeId: target?.themeId ?? null,
      screenId: target?.screenId ?? null,
    };
  }
  const editItem =
    workspace === 'prep'
      ? (usePrepTarget.getState().target?.itemId ?? null)
      : null;
  const deck = editItem === null ? undefined : serviceItem(editItem);
  return {
    workspace,
    serviceId,
    itemId: openItemId,
    sourceSong: isLibrarySource(view, openItemId)
      ? view.librarySong.songId
      : null,
    slideId:
      openItemId === null
        ? null
        : (tilesForView(view, openItemId)[selectedTile]?.slide.id ?? null),
    editItem,
    editSlide:
      deck !== undefined && hasSlides(deck)
        ? (focusedSlide(deck, selectionOf(deck))?.id ?? null)
        : null,
    preview: workspace === 'prep' ? usePrepTarget.getState().preview : null,
  };
}

/** Keeps the Back destination current as documents are deleted or restored. */
export function usePlaceTargets(api: LlpApi | undefined) {
  const [services, setServices] = useState<readonly ServiceEntry[]>([]);
  useEffect(() => {
    if (api === undefined) return undefined;
    return followLatest(
      {
        read: () => api.services.list(),
        subscribe: listener => api.services.subscribeList(listener),
      },
      {
        apply: setServices,
        failed: cause =>
          logFailure(api, 'Could not load services for navigation', cause),
      },
    );
  }, [api]);
  const serviceId = useShow(view => view.serviceId);
  const rows = useShow(view => view.rows);
  const bibleSources = useShow(view => view.bibleSources);
  const library = useSongDraft(view => view.library);
  const songIds = useMemo(
    () => new Set<SongId>(library.map(song => song.id)),
    [library],
  );
  const draftId = useSongDraft(view => view.draft?.song.id);
  const themes = useThemes(view => view.themes);
  const exists = (place: NavigationPlace): boolean => {
    const sameService = place.serviceId === serviceId;
    if (!sameService && !services.some(entry => entry.id === place.serviceId)) {
      return false;
    }
    switch (place.workspace) {
      case 'library':
        return (
          place.songId === null ||
          place.songId === draftId ||
          songIds.has(place.songId)
        );
      case 'screens':
        return (
          place.themeId === null ||
          themes?.themes.some(theme => theme.id === place.themeId) === true
        );
      case 'show':
      case 'prep':
        if (place.sourceSong !== null && !songIds.has(place.sourceSong)) {
          return false;
        }
        return (
          !sameService ||
          [
            place.editItem,
            place.sourceSong === null ? place.itemId : null,
          ].every(
            id =>
              id === null ||
              rows.some(row => row.id === id) ||
              bibleSources.some(source => source.id === id),
          )
        );
    }
  };
  return {exists, services};
}

/** Applies a validated place after any document reads and leave guards. */
export function selectPlace(place: NavigationPlace): void {
  if (place.workspace === 'screens') {
    if (place.themeId !== null) {
      requestTheme(place.themeId, place.screenId ?? undefined);
    }
    return;
  }
  if (place.workspace === 'library') {
    if (place.songId !== null) {
      openDeckAt(place.songId, place.slideId ?? undefined);
    }
    return;
  }
  const {itemId, editItem, editSlide} = place;
  const view = useShow.getState();
  const index =
    itemId === null
      ? -1
      : tilesForView(view, itemId).findIndex(
          tile => tile.slide.id === place.slideId,
        );
  useShow.setState({openItemId: itemId, selectedTile: Math.max(0, index)});
  if (place.workspace === 'prep') {
    usePrepTarget.setState({
      target: editItem === null ? null : {kind: 'item', itemId: editItem},
      preview: place.preview,
    });
    if (editItem !== null) openDeckAt(editItem, editSlide ?? undefined);
  }
}
