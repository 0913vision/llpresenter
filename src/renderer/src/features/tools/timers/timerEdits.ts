import type {LlpApi} from '@contracts/ipc/api';
import {duplicateAfter} from '@core/common/duplicateAfter';
import type {TimerId} from '@core/schema/common/ids';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {TimerDelete} from '@core/schema/tools/timerDeletion';
import type {TimerRename} from '@core/schema/tools/timerEdit';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {MAX_TIMER_DEFINITIONS} from '@core/schema/tools/timers';
import {
  type TimerEditDraft,
  validTimerConfiguration,
  type TimerConfiguration,
} from '@core/timers';
import {prepareTimerEdit} from './timerEditPlan';
import {
  editableSettings,
  gatedSettingsWrite,
  readSettings,
  unchangedSettings,
  writeSettings,
} from '@renderer/session/settingsWrites';

/** A named 타이머 definition ready to add. */
export type NewTimer = TimerConfiguration & {
  readonly id: TimerId;
  readonly name: string;
};

/** Deletes a 타이머 from the timers file. */
export function deleteTimer(
  api: LlpApi,
  edit: TimerDelete,
): Promise<EditResult> {
  return gatedSettingsWrite(api, () => api.settings.edit(edit));
}

/** Renames a 타이머 in the timers file. */
export function renameTimer(
  api: LlpApi,
  edit: TimerRename,
): Promise<EditResult> {
  return gatedSettingsWrite(api, () => api.settings.edit(edit));
}

/** Sets what a countdown does at zero without changing its other fields. */
export function saveTimerOverrun(
  api: LlpApi,
  change: {
    readonly id: TimerId;
    readonly overrun: boolean;
  },
): Promise<EditResult> {
  return writeSettings(api, async () => {
    const document = await editableSettings(api, 'timers');
    const timer = document.value.timers.find(item => item.id === change.id);
    if (timer?.kind !== 'countdown' && timer?.kind !== 'countdownTo') {
      throw new Error('Only countdowns can continue past zero');
    }
    if ((timer.overrun ?? true) === change.overrun) {
      return unchangedSettings(document, timer.id);
    }
    return {
      type: 'settings.update',
      name: 'timers',
      baseRevision: document.revision,
      value: {
        ...document.value,
        timers: document.value.timers.map(item =>
          item.id === timer.id ? {...timer, overrun: change.overrun} : item,
        ),
      },
    };
  });
}

/** A copy of one 타이머: its own id, the copy name, right after the original. */
export interface TimerCopy {
  readonly id: TimerId;
  readonly copyId: TimerId;
}

/** Adds a copy of a 타이머 right after the original, unless the list is full. */
export function duplicateTimer(
  api: LlpApi,
  copy: TimerCopy,
): Promise<EditResult> {
  return writeSettings(api, async () => {
    const document = await editableSettings(api, 'timers');
    const timers = duplicateAfter(document.value.timers, copy, {
      limit: MAX_TIMER_DEFINITIONS,
      maxName: NAME_LIMIT,
    });
    return timers === document.value.timers
      ? unchangedSettings(document)
      : {
          type: 'settings.update',
          name: 'timers',
          baseRevision: document.revision,
          value: {...document.value, timers},
        };
  });
}

/**
 * Adds a new 타이머 to the timers file; rejects when its configuration is invalid.
 */
export function saveNewTimer(
  api: LlpApi,
  timer: NewTimer,
): Promise<EditResult> {
  if (!timer.name.trim() || timer.name.length > NAME_LIMIT) {
    return Promise.reject(new Error('Invalid timer name'));
  }
  if (!validTimerConfiguration(timer)) {
    return Promise.reject(new Error('Invalid timer configuration'));
  }
  return writeSettings(api, async () => {
    const document = await editableSettings(api, 'timers');
    const existing = document.value.timers.find(item => item.id === timer.id);
    if (existing) {
      const saved = new Map<string, unknown>(Object.entries(existing));
      if (
        Object.entries(timer).some(
          ([key, value]) =>
            key !== 'name' &&
            (key === 'overrun' ? (saved.get(key) ?? true) : saved.get(key)) !==
              value,
        )
      ) {
        throw new Error('The timer ID is already in use');
      }
      return unchangedSettings(document, timer.id);
    }
    if (document.value.timers.length >= MAX_TIMER_DEFINITIONS) {
      throw new Error('The timer list is full');
    }
    return {
      type: 'settings.update',
      name: 'timers',
      baseRevision: document.revision,
      value: {
        ...document.value,
        timers: [...document.value.timers, timer],
      },
    };
  });
}

/** One 타이머's new configuration; its id and name stay. */
export interface TimerReconfiguration {
  readonly id: TimerId;
  readonly draft: TimerEditDraft;
}

/** Saves the new configuration of one 타이머, keeping its id and name. */
export function saveTimerEdit(
  api: LlpApi,
  edit: TimerReconfiguration,
): Promise<EditResult> {
  return writeSettings(api, async () => {
    const document = await readSettings(api, 'timers');
    const plan = prepareTimerEdit(document, edit.id, edit.draft);
    if (plan.kind === 'unchanged') {
      return {ok: true, value: {id: 'timers', revision: plan.revision}};
    }
    if (plan.kind === 'refused') {
      throw new Error(`The timer edit was refused: ${plan.reason}`);
    }
    return plan.edit;
  });
}
