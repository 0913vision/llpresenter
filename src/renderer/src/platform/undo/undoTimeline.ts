import {useSyncExternalStore} from 'react';
import {PendingDelete} from './pendingDelete';
import {historyFocusRequest} from './historyFocus';
import {captureRows, revealRows} from './listHistory';
import type {ListSelection} from '@core/common/undoHistory';
import {InTurn} from '@core/common/inTurn';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import {NOTHING_TO_REDO, NOTHING_TO_UNDO} from '../problemReasons';

/** Where a step that ran back or forward shows, so the window can bring it up. */
export type UndoPlace =
  | {
      readonly kind: 'service';
      readonly itemId: string;
      readonly itemIds?: readonly string[] | undefined;
      /** The order that must be on screen before restoring an order choice. */
      readonly orderIds?: readonly string[] | undefined;
      readonly slideId?: string | undefined;
      readonly selection?: ListSelection | undefined;
    }
  | {
      readonly kind: 'song';
      readonly songId: string;
      readonly selection?: ListSelection | undefined;
    }
  | {
      readonly kind: 'deck';
      readonly deckId: string;
      readonly slides?: ReadonlyArray<{readonly id: string}>;
      readonly selection: ListSelection;
    }
  | {readonly kind: 'media'; readonly mediaId: string};

/** A history that keeps its own steps: service edits, or deletions of one kind. */
export interface UndoOwner {
  /** Marks replay that only changes one of the editable lists in 진행. */
  readonly effect?: 'show-list' | undefined;
  /**
   * Runs this history's latest step back, or forward again; false when it
   * could not, after telling `report` why if the operator should know.
   */
  readonly replay: (
    kind: 'undo' | 'redo',
    report: (notice: Notice) => void,
    current?: () => boolean,
  ) => Promise<boolean>;
  /** Where its latest step that ran shows, if anywhere. */
  readonly place?: (() => UndoPlace | undefined) | undefined;
}

/**
 * The toolbar tab a step was made in. 실행 취소 runs back only the steps of
 * the tab on screen, each tab with its own history.
 */
export type UndoTab = 'show' | 'prep' | 'library' | 'screens';

/** A step of the timeline: whose it is, and the tab it was made in. */
interface Entry {
  readonly owner: UndoOwner;
  readonly tab: UndoTab;
  readonly before?: ListSelection | undefined;
  readonly after?: ListSelection | undefined;
}

/**
 * How many steps the window can undo and redo, and whether one is running now.
 */
export interface UndoTimelineState {
  readonly undo: number;
  readonly redo: number;
  readonly busy: boolean;
}

const LIMIT = 200;

/**
 * The order of the undoable steps of each tab of this window. Each history
 * keeps its own steps; this keeps which one came last in the tab on screen,
 * so 실행 취소 runs back the latest step made there, as PowerPoint does in one
 * document.
 *
 * A history runs back only its own latest step. Its steps stay in one tab:
 * a step it makes in another tab drops the ones it made before elsewhere,
 * which could no longer run in their order.
 */
class UndoTimeline {
  private readonly deletes = new Map<UndoTab, PendingDelete>();

  trackDelete(save: Promise<boolean>): void {
    const pending = this.deletes.get(this.tab) ?? new PendingDelete();
    this.deletes.set(this.tab, pending);
    pending.track(save);
    this.publish(this.state.busy);
    const refresh = (): void => this.publish(this.state.busy);
    save.then(refresh, refresh);
  }

  private undo: Entry[] = [];
  private redo: Entry[] = [];
  private tab: UndoTab = 'prep';
  /** The steps that run, one after another in the order pressed. */
  private readonly running = new InTurn();
  private state: UndoTimelineState = {undo: 0, redo: 0, busy: false};
  private readonly listeners = new Set<() => void>();
  private readonly placeListeners = new Set<(place: UndoPlace) => void>();

  readonly get = (): UndoTimelineState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The tab on screen, whose steps 실행 취소 and 다시 실행 run. */
  showTab(tab: UndoTab): void {
    if (this.tab === tab) return;
    this.tab = tab;
    this.publish(this.state.busy);
  }

  /**
   * A new step of an owner, in the tab on screen unless the owner's steps
   * always belong to one tab: it comes last there, and nothing of that tab or
   * that owner can be redone.
   */
  record(
    owner: UndoOwner,
    tab: UndoTab = this.tab,
    {
      before = captureRows(owner),
      after = captureRows(owner),
    }: {
      readonly before?: ListSelection | undefined;
      readonly after?: ListSelection | undefined;
    } = {},
  ): void {
    this.undo = [
      ...this.undo.filter(entry => entry.owner !== owner || entry.tab === tab),
      {owner, tab, before, after},
    ].slice(-LIMIT);
    this.redo = this.redo.filter(
      entry => entry.owner !== owner && entry.tab !== tab,
    );
    this.publish(this.state.busy);
  }

  /**
   * Puts back `count` steps of an owner whose history came back, such as a
   * song that 실행 취소 brought back with its edits, last in their tab. What
   * can be redone stays.
   */
  resume(owner: UndoOwner, count: number, tab: UndoTab): void {
    this.undo = [
      ...this.undo.filter(entry => entry.owner !== owner),
      ...Array.from({length: count}, () => ({owner, tab})),
    ].slice(-LIMIT);
    this.publish(this.state.busy);
  }

  /**
   * Takes away the latest step of an owner that the owner ran back on its own,
   * such as from the 되돌리기 of a notice.
   */
  drop(owner: UndoOwner): void {
    const index = this.undo.findLastIndex(entry => entry.owner === owner);
    if (index < 0) return;
    this.undo = [...this.undo.slice(0, index), ...this.undo.slice(index + 1)];
    this.publish(this.state.busy);
  }

  /** Hears where each step that ran shows, to bring it into view. */
  readonly onPlace = (listener: (place: UndoPlace) => void): (() => void) => {
    this.placeListeners.add(listener);
    return () => this.placeListeners.delete(listener);
  };

  /** Drops the steps of an owner whose history is gone, such as a closed service. */
  forget(owner: UndoOwner): void {
    this.undo = this.undo.filter(entry => entry.owner !== owner);
    this.redo = this.redo.filter(entry => entry.owner !== owner);
    this.publish(this.state.busy);
  }

  /**
   * Runs back, or forward again, the latest step of the tab on screen. A press
   * made while another step runs waits for it and then runs, so quick presses
   * each count.
   */
  replay(
    kind: 'undo' | 'redo',
    report: (notice: Notice) => void,
  ): Promise<boolean> {
    const current = historyFocusRequest();
    const tab = this.tab;
    const pending = kind === 'undo' ? this.deletes.get(tab)?.take() : undefined;
    return this.running.run(async () => {
      if (pending && (!(await pending) || this.tab !== tab)) return false;
      return this.replayNow(kind, report, current);
    });
  }

  private async replayNow(
    kind: 'undo' | 'redo',
    report: (notice: Notice) => void,
    current: () => boolean,
  ): Promise<boolean> {
    const from = kind === 'undo' ? this.undo : this.redo;
    const index = from.findLastIndex(this.canReplay);
    const entry = from[index];
    if (entry === undefined) return false;
    const rest = from.filter((_, at) => at !== index);
    if (kind === 'undo') this.undo = rest;
    else this.redo = rest;
    this.publish(true);
    const {owner} = entry;
    let done = false;
    try {
      done = await owner.replay(kind, report, current);
    } finally {
      if (done && kind === 'undo') this.redo = [...this.redo, entry];
      if (done && kind === 'redo') this.undo = [...this.undo, entry];
      this.publish(false);
    }
    if (!current()) return done;
    if (
      done &&
      revealRows(owner, kind === 'undo' ? entry.before : entry.after)
    ) {
      return true;
    }
    const place = done ? owner.place?.() : undefined;
    if (place !== undefined) {
      for (const listener of this.placeListeners) listener(place);
    }
    return done;
  }

  private readonly canReplay = ({tab, owner}: Entry): boolean =>
    tab === this.tab && (tab !== 'show' || owner.effect === 'show-list');

  private publish(busy: boolean): void {
    this.state = {
      undo:
        this.undo.filter(this.canReplay).length +
        Number(this.deletes.get(this.tab)?.available ?? false),
      redo: this.redo.filter(this.canReplay).length,
      busy,
    };
    for (const listener of this.listeners) listener();
  }
}

/** The one timeline of this window. */
export const undoTimeline = new UndoTimeline();

/** The timeline's counts, so 실행 취소 and 다시 실행 show whether they can run. */
export function useUndoTimeline(): UndoTimelineState {
  return useSyncExternalStore(undoTimeline.subscribe, undoTimeline.get);
}

/** Why 실행 취소 or 다시 실행 cannot run now; nothing when it can. */
export function undoReason(kind: 'undo' | 'redo'): string | undefined {
  const state = undoTimeline.get();
  if (!state.busy && state[kind] > 0) return undefined;
  return kind === 'undo' ? NOTHING_TO_UNDO : NOTHING_TO_REDO;
}

/** The notice of a step a history could not run back or forward again. */
export function undoFailure(kind: 'undo' | 'redo', what: string): Notice {
  return {
    key: `undo:${what}`,
    kind: 'warning',
    icon: 'warning',
    title: `${what} 작업을 ${kind === 'undo' ? '되돌리지' : '다시 실행하지'} 못했습니다.`,
    time: noticeTime(),
  };
}

/** For a part without notices: a step that could not run goes to the log. */
export function logUndoProblem(notice: Notice): void {
  console.error('Undo failed:', notice.key);
}
