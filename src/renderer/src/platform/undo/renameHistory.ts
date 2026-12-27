import type {Notice} from '@renderer/ui/popups/notices';
import {undoFailure, undoTimeline, type UndoOwner} from './undoTimeline';
import {pushUndoStep, type ListSelection} from '@core/common/undoHistory';

/**
 * One rename that 실행 취소 can run back: the names before and after, and how
 * to give the renamed item a name again.
 */
export interface RenameStep {
  readonly before: string;
  readonly after: string;
  /** Gives the name without recording a new step; false when it was refused. */
  readonly rename: (name: string) => Promise<boolean>;
}

/**
 * Renames of one kind in the window's 실행 취소 timeline.
 */
class RenameHistory implements UndoOwner {
  private undo: RenameStep[] = [];
  private redo: RenameStep[] = [];

  constructor(readonly effect?: UndoOwner['effect']) {}

  /** A rename that went through; an unchanged name is no step. */
  record(
    step: RenameStep,
    before?: ListSelection,
    after?: ListSelection,
  ): void {
    if (step.before === step.after) return;
    pushUndoStep(this.undo, step);
    this.redo = [];
    undoTimeline.record(this, undefined, {before, after});
  }

  readonly replay = async (
    kind: 'undo' | 'redo',
    report: (notice: Notice) => void,
  ): Promise<boolean> => {
    const from = kind === 'undo' ? this.undo : this.redo;
    const step = from.at(-1);
    if (step === undefined) return false;
    const done = await step.rename(kind === 'undo' ? step.before : step.after);
    from.pop();
    if (!done) {
      report(undoFailure(kind, '이름 바꾸기'));
      return false;
    }
    (kind === 'undo' ? this.redo : this.undo).push(step);
    return true;
  };

  /** Forgets every step, as a closed window does. */
  forget(): void {
    this.undo = [];
    this.redo = [];
    undoTimeline.forget(this);
  }
}

/** The 예배 and 템플릿 renames that 실행 취소 runs back. */
export const renameHistory = new RenameHistory();

/** Playlist renames can also be replayed in 진행. */
export const playlistRenameHistory = new RenameHistory('show-list');

/** Media items have their own rows in the media grid. */
export const mediaRenameHistory = new RenameHistory('show-list');
