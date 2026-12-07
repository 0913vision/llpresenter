import {
  parseNotesDetached,
  parseNotesDrag,
  parseNotesPoint,
  parseNotesZone,
  parseNotesSnapshot,
} from '@core/schema/app/slideNotes';
import {message, push, query, signal} from './endpoint';

/** Operator slide notes and the detached window state. */
export const slideNotesEndpoints = {
  open: signal('window:notes:open'),
  tearOff: message('window:notes:tear-off', parseNotesPoint),
  beginTearOff: message('window:notes:begin-tear-off', parseNotesPoint),
  ready: signal('window:notes:ready'),
  dock: signal('window:notes:dock'),
  dockedReady: signal('window:notes:docked-ready'),
  dockZone: message('window:notes-dock-zone:set', parseNotesZone),
  drag: message('window:notes:drag', parseNotesDrag),
  dockHover: push('window:notes-dock-hover:changed', parseNotesDetached),
  detached: query('window:notes-detached:get', parseNotesDetached),
  detachedChanged: push('window:notes-detached:changed', parseNotesDetached),
  get: query('window:notes:get', parseNotesSnapshot),
  set: message('window:notes:set', parseNotesSnapshot),
  changed: push('window:notes:changed', parseNotesSnapshot),
};
