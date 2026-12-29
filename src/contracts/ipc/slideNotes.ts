import {
  parseNotesDetached,
  parseNotesDrag,
  parseNotesTearOff,
  parseNotesZone,
} from '@core/schema/app/slideNotes';
import {message, push, signal} from './endpoint';

export const NOTES_CHILD_NAME = 'llp-slide-notes';

/** Operator slide notes and the detached window state. */
export const slideNotesEndpoints = {
  beginTearOff: message('window:notes:begin-tear-off', parseNotesTearOff),
  ready: signal('window:notes:ready'),
  dock: signal('window:notes:dock'),
  dockedReady: signal('window:notes:docked-ready'),
  dockZone: message('window:notes-dock-zone:set', parseNotesZone),
  drag: message('window:notes:drag', parseNotesDrag),
  dockHover: push('window:notes-dock-hover:changed', parseNotesDetached),
  redock: push('window:notes:redock', parseNotesDetached),
  pin: message('window:notes:pin', parseNotesDetached),
  pinChanged: push('window:notes:pin:changed', parseNotesDetached),
};
