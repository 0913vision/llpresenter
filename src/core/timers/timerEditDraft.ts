import type {Timer} from '@core/schema/tools/timers';
import type {TimerConfiguration} from './timerConfiguration';

/** The settings of a 타이머 while it is edited. */
export type TimerEditDraft = TimerConfiguration;

/**
 * The edit settings of a saved 타이머. An unset `overrun` reads as true.
 */
export function timerEditDraft(timer: Timer): TimerEditDraft {
  switch (timer.kind) {
    case 'countdown':
      return {
        kind: timer.kind,
        duration: timer.duration,
        overrun: timer.overrun ?? true,
      };
    case 'countdownTo':
      return {
        kind: timer.kind,
        ...(timer.date === undefined ? {} : {date: timer.date}),
        time: timer.time,
        overrun: timer.overrun ?? true,
      };
    case 'elapsed':
      return {kind: timer.kind, start: timer.start};
    case 'clock':
      return {kind: timer.kind};
  }
}
