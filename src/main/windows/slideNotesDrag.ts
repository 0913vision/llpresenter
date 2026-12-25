import type {BrowserWindow} from 'electron';
import {isNotesDrag} from '@core/app';
import type {NotesDrag, NotesPoint} from '@core/schema/app/slideNotes';

type DragWindow = Pick<BrowserWindow, 'getPosition' | 'setPosition'>;

interface DragStart {
  readonly cursor: NotesPoint;
  readonly origin: NotesPoint;
}

interface DockCallbacks {
  readonly over: (point: NotesPoint) => boolean;
  readonly highlight: (visible: boolean) => void;
  readonly dock: () => void;
}

/** Moves a captured title drag and commits docking only at release. */
export class NotesWindowDrag {
  private start: DragStart | null = null;
  private highlighted = false;
  private moving = false;

  constructor(private readonly callbacks: DockCallbacks) {}

  handle(win: DragWindow, {phase, point}: NotesDrag): void {
    if (phase === 'start') {
      this.clear();
      const [x = 0, y = 0] = win.getPosition();
      this.start = {cursor: point, origin: {x, y}};
      return;
    }
    const start = this.start;
    if (start === null) return;
    if (phase === 'cancel') {
      if (this.moving) win.setPosition(start.origin.x, start.origin.y);
      this.clear();
      return;
    }
    this.moving ||= isNotesDrag(start.cursor, point);
    const over = this.moving && this.callbacks.over(point);
    if (this.moving) {
      win.setPosition(
        start.origin.x + point.x - start.cursor.x,
        start.origin.y + point.y - start.cursor.y,
      );
    }
    if (phase === 'drop') {
      if (over) this.callbacks.dock();
      this.clear();
    } else {
      this.highlight(over);
    }
  }

  dock(): void {
    this.callbacks.dock();
    this.clear();
  }

  clear(): void {
    this.start = null;
    this.moving = false;
    this.clearHighlight();
  }

  updateHighlight(point: NotesPoint): void {
    this.highlight(this.callbacks.over(point));
  }

  clearHighlight(): void {
    this.highlight(false);
  }

  private highlight(value: boolean): void {
    if (this.highlighted === value) return;
    this.highlighted = value;
    this.callbacks.highlight(value);
  }
}
