import type {Timer} from '@core/schema/tools/timers';
import {hasTimerToken, TIMER_TOKEN} from '@renderer/rendering/timerTokens';

type NamedTimer = Pick<Timer, 'id' | 'name'>;

/** Reserve real names before numbering duplicates, and keep stored tokens distinct. */
export function timerNames(timers: readonly NamedTimer[]) {
  const names = timers.map(timer => timer.name.replace(/[\\{}]/gu, '\\$&'));
  const reserved = new Set(names);
  const byName = new Map<string, string>();
  const byId = new Map<string, string>();
  timers.forEach((timer, index) => {
    const name = names[index] ?? '';
    let label = name;
    let number = 1;
    while (byName.has(label) || hasTimerToken(`{${label}}`)) {
      do {
        number += 1;
        label = `${name} (${number})`;
      } while (reserved.has(label));
    }
    byName.set(label, timer.id);
    byId.set(timer.id, label);
  });
  return {
    values: [...byName.keys()],
    display: (text: string) =>
      text.replace(TIMER_TOKEN, (token, id: string) => {
        const label = byId.get(id);
        return label === undefined ? token : `{${label}}`;
      }),
    store: (text: string) =>
      text.replace(/\{((?:\\[\\{}]|[^\\{}])*)\}/gu, (token, label: string) => {
        const id = byName.get(label);
        return id === undefined ? token : `{timer:${id}}`;
      }),
  };
}
