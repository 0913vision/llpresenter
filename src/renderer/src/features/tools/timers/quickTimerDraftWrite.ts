import type {LlpApi} from '@contracts/ipc/api';
import {createTimerId} from '@core/schema/common/ids';
import type {EditResult} from '@core/schema/services/contentEdit';
import {MAX_TIMER_DEFINITIONS} from '@core/schema/tools/timers';
import {validTimerConfiguration, type TimerConfiguration} from '@core/timers';
import {
  editableSettings,
  writeSettings,
} from '@renderer/session/settingsWrites';

const QUICK_TIMER_NAME = '빠른 타이머';

/** The one timer definition reused by the draft strip. */
export const QUICK_TIMER_ID = createTimerId(
  '6c30b1b4-d31e-4355-8cc4-11d8735f8880',
);

/** Replaces the draft's last duration without growing the saved timer list. */
export function saveQuickTimerDraft(
  api: LlpApi,
  configuration: TimerConfiguration,
): Promise<EditResult> {
  if (!validTimerConfiguration(configuration)) {
    return Promise.reject(new Error('Invalid quick timer configuration'));
  }
  return writeSettings(api, async () => {
    const document = await editableSettings(api, 'timers');
    const timers = document.value.timers.filter(
      timer => timer.id !== QUICK_TIMER_ID,
    );
    if (timers.length >= MAX_TIMER_DEFINITIONS) {
      throw new Error('The timer list is full');
    }
    return {
      type: 'settings.update',
      name: 'timers',
      baseRevision: document.revision,
      value: {
        ...document.value,
        timers: [
          ...timers,
          {id: QUICK_TIMER_ID, name: QUICK_TIMER_NAME, ...configuration},
        ],
      },
    };
  });
}
