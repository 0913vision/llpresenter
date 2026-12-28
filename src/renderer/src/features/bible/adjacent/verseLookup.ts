import type {BibleLookupReply} from '@core/schema/bible/bibleLookup';
import {logFailure} from '@renderer/platform/logFailure';
import {PASSAGE_LOAD_FAILED} from '@renderer/platform/problemReasons';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';

const key = 'bible:verse';
interface NoticeTarget {
  readonly report: (notice: Notice) => void;
  readonly dismiss: (key: string) => void;
}

let target: NoticeTarget | undefined;

/** The control window receives warnings even from keys outside a panel. */
export function connectVerseNotices(window: NoticeTarget): () => void {
  target = window;
  return () => {
    if (target === window) target = undefined;
  };
}

export function verseLoaded(): void {
  target?.dismiss(key);
}

export function verseFailed(reason?: string, report = target?.report): void {
  report?.({...warningNotice(key, PASSAGE_LOAD_FAILED), detail: reason});
}

/** Reads a chosen passage, keeping only the answer to the latest command. */
export async function readVerse(
  read: () => Promise<BibleLookupReply>,
  current: () => boolean,
  report?: (notice: Notice) => void,
) {
  try {
    const reply = await withinLookupTimeout(read);
    if (!current()) return null;
    if (!reply.result.ok) {
      const {message} = reply.result.error;
      logFailure(
        window.llp,
        'Could not read a Bible passage',
        new Error(message),
      );
      verseFailed(message, report);
      return null;
    }
    verseLoaded();
    return reply.result.value;
  } catch (cause) {
    if (current()) {
      logFailure(window.llp, 'Could not read a Bible passage', cause);
      verseFailed(undefined, report);
    }
    return null;
  }
}
