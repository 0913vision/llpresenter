import {sameJson} from '@core/common/sameJson';
import type {ScreenId, SlideId, SongId, ThemeId} from '@core/schema/common/ids';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';

interface Place {
  readonly serviceId: string | null;
}

/** The selected slide in the 준비 details panel. */
export interface PrepPreviewSelection {
  readonly scope: string;
  readonly slideId: SlideId;
}

/** The IDs needed to return to a place without retaining its document. */
export type NavigationPlace = Place &
  (
    | {
        readonly workspace: 'show' | 'prep';
        readonly itemId: string | null;
        readonly sourceSong: SongId | null;
        readonly slideId: SlideId | null;
        readonly editItem: string | null;
        readonly editSlide: SlideId | null;
        readonly preview: PrepPreviewSelection | null;
      }
    | {
        readonly workspace: 'library';
        readonly songId: SongId | null;
        readonly slideId: SlideId | null;
      }
    | {
        readonly workspace: 'screens';
        readonly themeId: ThemeId | null;
        readonly screenId: ScreenId | null;
      }
  );

const HISTORY_LIMIT = 50;

/** Records the origin of a completed navigation. */
export function pushPlace(
  history: readonly NavigationPlace[],
  origin: NavigationPlace,
  destination: NavigationPlace,
): readonly NavigationPlace[] {
  if (sameJson(origin, destination)) return history;
  return [...history.slice(1 - HISTORY_LIMIT), origin];
}

/** Finds the next available destination and the stack after returning to it. */
export function backPlace(
  history: readonly NavigationPlace[],
  exists: (place: NavigationPlace) => boolean,
): {
  readonly place: NavigationPlace;
  readonly remaining: readonly NavigationPlace[];
} | null {
  const index = history.findLastIndex(exists);
  const place = history[index];
  return place === undefined
    ? null
    : {place, remaining: history.slice(0, index)};
}

/** Whether Back owns this key after the focused control has had it. */
export function takesBackKey(
  event: KeyboardEvent,
  textOwnsKey: boolean,
): boolean {
  return (
    event.key === 'ArrowLeft' &&
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.repeat &&
    !event.isComposing &&
    !event.defaultPrevented &&
    !textOwnsKey
  );
}

export type NavigationGuard = (proceed: () => void) => void;

type Jump = (
  workspace: Workspace,
  apply: () => void,
  guard?: NavigationGuard,
) => void;

let navigate: Jump | undefined;

/** Connects feature requests to the control window that owns its history. */
export function attachWorkspaceNavigation(jump: Jump): () => void {
  navigate = jump;
  return () => {
    if (navigate === jump) navigate = undefined;
  };
}

/** Runs the change as part of a jump, after the window captures its origin. */
export function workspaceJump(
  workspace: Workspace,
  apply: () => void,
  guard?: NavigationGuard,
): void {
  if (navigate !== undefined) navigate(workspace, apply, guard);
  else if (guard !== undefined) guard(apply);
  else apply();
}
