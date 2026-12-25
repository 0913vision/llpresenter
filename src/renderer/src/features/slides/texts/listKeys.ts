import type {KeyboardEvent} from 'react';
import {changeLevel} from '@core/slides';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';

export function listKeys(
  event: KeyboardEvent<HTMLTextAreaElement>,
  {
    bullets,
    many,
    stay,
    write,
  }: {
    readonly bullets: boolean;
    readonly many: boolean;
    readonly stay: boolean;
    readonly write: (text: string, separate: boolean) => void;
  },
): boolean {
  const {key, altKey, shiftKey, ctrlKey, metaKey, currentTarget: field} = event;
  const tab = key === 'Tab' && !altKey && !ctrlKey && !metaKey;
  const arrow =
    altKey && shiftKey && (key === 'ArrowRight' || key === 'ArrowLeft');
  if (tab && (stay || bullets)) {
    event.preventDefault();
    event.stopPropagation();
  }
  if (!bullets || field.readOnly || ctrlKey || metaKey || (altKey && !arrow)) {
    return event.defaultPrevented;
  }
  const {
    value: text,
    selectionStart: start,
    selectionEnd: end,
    selectionDirection: direction,
  } = field;
  const first = text.lastIndexOf('\n', start - 1) + 1;
  const tabs = /^\t*/u.exec(text.slice(first))?.[0] ?? '';
  const backspace =
    key === 'Backspace' &&
    !shiftKey &&
    start === end &&
    tabs !== '' &&
    start <= first + tabs.length;
  const enter =
    key === 'Enter' && many && tabs !== '' && start >= first + tabs.length;
  if (!tab && !arrow && !backspace && !enter) return event.defaultPrevented;
  event.preventDefault();
  event.stopPropagation();
  const insert = `\n${tabs.slice(0, 2)}`;
  const next = enter
    ? {
        text: text.slice(0, start) + insert + text.slice(end),
        start: start + insert.length,
        end: start + insert.length,
      }
    : changeLevel(
        {text, start, end},
        (tab ? shiftKey : key !== 'ArrowRight') ? -1 : 1,
        arrow,
      );
  if (next === undefined || next.text.length > SLIDE_LIMITS.text) {
    return event.defaultPrevented;
  }
  field.value = next.text;
  field.setSelectionRange(next.start, next.end, direction);
  write(next.text, true);
  return true;
}
