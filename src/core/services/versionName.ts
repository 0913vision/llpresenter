import {NAME_LIMIT} from '@core/schema/common/primitives';
import {copyName} from '@core/common/copyName';

export function versionName(
  name: string,
  time: number,
  taken: readonly string[],
): string {
  const date = new Date(time);
  const clock = [date.getHours(), date.getMinutes()]
    .map(value => String(value).padStart(2, '0'))
    .join(':');
  const suffix = ` (${date.getMonth() + 1}월 ${date.getDate()}일 ${clock})`;
  const base = Array.from(name.normalize('NFC')).reduce(
    (text, letter) =>
      text.length + letter.length <= NAME_LIMIT - suffix.length
        ? text + letter
        : text,
    '',
  );
  const candidate = base.trimEnd() + suffix;
  return taken.some(other => other.trim().normalize('NFC') === candidate)
    ? copyName(candidate, taken, {maxLength: NAME_LIMIT})
    : candidate;
}
