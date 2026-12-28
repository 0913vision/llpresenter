import {expect, it} from 'vitest';
import {createTimerId} from '@core/schema/common/ids';
import {timerNames} from '@renderer/features/tools/props/timerNames';

function timer(n: number, name: string) {
  return {
    id: createTimerId(`00000000-0000-4000-8000-00000000000${n}`),
    name,
  };
}

it('round trips duplicate names, reserved suffixes and braces in tab order', () => {
  const list = [
    timer(1, '끝'),
    timer(2, '끝'),
    timer(3, '끝 (2)'),
    timer(4, '{다음} 순서'),
  ];
  const names = timerNames(list);
  const stored = list.map(item => `{timer:${item.id}}`).join(' ');
  const displayed = String.raw`{끝} {끝 (3)} {끝 (2)} {\{다음\} 순서}`;
  expect(names.display(stored)).toBe(displayed);
  expect(names.store(displayed)).toBe(stored);
});

it('uses the current name and preserves missing tokens and unrelated braces', () => {
  const renamed = timer(1, '새 이름');
  const names = timerNames([renamed]);
  const missing = `{timer:${timer(2, '삭제').id}}`;
  const stored = `{timer:${renamed.id}} ${missing} {이전 이름}`;
  const displayed = `{새 이름} ${missing} {이전 이름}`;
  expect(names.display(stored)).toBe(displayed);
  expect(names.store(displayed)).toBe(stored);
});
