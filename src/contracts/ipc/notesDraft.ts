import {parseNotesSnapshot} from '@core/schema/app/notesDraft';
import {message, push, query, signal} from './endpoint';

/** The temporary separate-window draft's calls. */
export const notesDraftEndpoints = {
  open: signal('window:notes:open'),
  get: query('window:notes:get', parseNotesSnapshot),
  set: message('window:notes:set', parseNotesSnapshot),
  changed: push('window:notes:changed', parseNotesSnapshot),
};
