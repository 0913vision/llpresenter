import {useEffect, useLayoutEffect, useRef, useState, type JSX} from 'react';
import type {NotesZone} from '@core/schema/app/slideNotes';
import {
  isHiddenWorkspace,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';
import {tokenPixels} from '@renderer/ui/tokenPixels';
import {notesLandingOffset} from './notesDockGeometry';
import {SlideNotesPanelBody} from './SlideNotesCues';
import {useSlideNotes} from './slideNotesContext';
import styles from './slideNotes.module.css';

export const NOTES_SIDEBAR = '[data-notes-dock-zone]';

/** The sidebar bounds in the control renderer's CSS coordinates. */
export function notesSidebarZone(sidebar: Element | null): NotesZone | null {
  if (sidebar === null || isHiddenWorkspace(workspaceFrame(sidebar))) {
    return null;
  }
  const {x, y, width, height} = sidebar.getBoundingClientRect();
  return width < 1 || height < 1
    ? null
    : {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
      };
}

function savedHeight(
  saved: number,
  minimum: number,
  available: number,
): string {
  return `${Math.max(minimum, Math.min(saved, available))}px`;
}

function shrinkableHeight(row: Element): number {
  return (
    row.getBoundingClientRect().height -
    (parseFloat(getComputedStyle(row).minHeight) || 0)
  );
}

/** Marks the notes slot above 진행 도구 without resizing either neighbor. */
export function NotesDockTarget({
  detached,
}: {
  readonly detached: boolean;
}): JSX.Element {
  const marker = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const visible = detached && hover;
  const notes = useSlideNotes();
  useEffect(() => window.llp?.window.onSlideNotesDockHover(setHover), []);
  useLayoutEffect(() => {
    const element = marker.current;
    const sidebar = element?.closest(NOTES_SIDEBAR);
    const preview = sidebar?.querySelector(
      '[data-resize-panel="show.preview"]',
    );
    const tools = element?.closest('[data-resize-panel="show.tools"]');
    if (!visible || !element || !sidebar || !preview || !tools) return;
    const placeMarker = (): void => {
      const gap = tokenPixels(getComputedStyle(sidebar), '--panel-gap');
      const saved = parseFloat(
        getComputedStyle(sidebar).getPropertyValue('--notes-height'),
      );
      const available =
        Math.max(0, shrinkableHeight(tools)) +
        Math.max(0, shrinkableHeight(preview)) -
        gap;
      const minimum =
        tokenPixels(getComputedStyle(sidebar), '--size-panel-header') +
        tokenPixels(getComputedStyle(sidebar), '--size-row');
      element.style.height = Number.isFinite(saved)
        ? savedHeight(saved, minimum, available)
        : '';
      const offset = notesLandingOffset({
        insertionHeight: element.getBoundingClientRect().height + gap,
        unusedToolsHeight: shrinkableHeight(tools),
        shrinkablePreviewHeight: shrinkableHeight(preview),
      });
      element.style.translate = `0 ${-offset}px`;
    };
    placeMarker();
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(placeMarker)
        : undefined;
    resize?.observe(element);
    resize?.observe(preview);
    resize?.observe(tools);
    return () => resize?.disconnect();
  }, [visible]);
  useLayoutEffect(() => {
    const api = window.llp?.window;
    const sidebar = marker.current?.closest(NOTES_SIDEBAR) ?? null;
    if (api === undefined || sidebar === null) return;
    const reportZone = (): void =>
      api.setSlideNotesDockZone(notesSidebarZone(sidebar));
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(reportZone)
        : undefined;
    const visibility = new MutationObserver(reportZone);
    const frame = workspaceFrame(sidebar);
    if (frame !== null) {
      visibility.observe(frame, {
        attributes: true,
        attributeFilter: ['aria-hidden'],
      });
    }
    resize?.observe(sidebar);
    window.addEventListener('resize', reportZone);
    reportZone();
    return () => {
      resize?.disconnect();
      visibility.disconnect();
      window.removeEventListener('resize', reportZone);
      api.setSlideNotesDockZone(null);
    };
  }, []);
  return (
    <div
      ref={marker}
      aria-hidden="true"
      inert
      className={styles.dockMarker}
      data-notes-dock-hover={visible || undefined}
    >
      {visible ? (
        <div className={styles.dockMeasure}>
          <div className={styles.dockMeasureHeader} />
          <SlideNotesPanelBody {...notes} />
        </div>
      ) : null}
    </div>
  );
}
