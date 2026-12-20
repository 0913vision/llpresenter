import {MEDIA_END_OPTIONS} from '../choices/mediaChoices';
import {menuAvailability, type MenuItem} from './menuModel';

export type MediaEnd = (typeof MEDIA_END_OPTIONS)[number]['value'];

export const NO_PLAYBACK_REASON = '이미지는 재생할 수 없습니다.';

/** The shared end submenu for videos and images. */
export function mediaEndRow(
  current: MediaEnd,
  change: (end: MediaEnd) => void,
  reason?: string,
): MenuItem {
  return {
    kind: 'item',
    id: 'end',
    label: '끝나면',
    ...menuAvailability(reason),
    submenu: MEDIA_END_OPTIONS.map(({value, label}) => ({
      kind: 'item',
      id: `end-${value}`,
      label,
      check: 'radio',
      checked: current === value,
      onSelect: () => change(value),
    })),
  };
}
