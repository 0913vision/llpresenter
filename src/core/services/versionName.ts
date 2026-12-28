import {NAME_LIMIT} from '@core/schema/common/primitives';
import {versionName as datedName} from '@core/common/versionName';

export function versionName(
  name: string,
  time: number,
  taken: readonly string[],
): string {
  return datedName(name, time, {taken, maxLength: NAME_LIMIT});
}
