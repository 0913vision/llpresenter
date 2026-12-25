import type {KeyboardEvent} from 'react';
import {isComposing} from '../fields/ime';
import {isInTextEntry} from '../fields/textEntry';

/** Takes Enter on a list row, leaving composition and other modifiers alone. */
export function takeRowEnter(
  event: KeyboardEvent,
): 'rename' | 'open' | undefined {
  if (
    event.key !== 'Enter' ||
    event.altKey ||
    event.shiftKey ||
    event.metaKey ||
    isInTextEntry(event.target)
  ) {
    return undefined;
  }
  event.stopPropagation();
  if (isComposing(event)) return undefined;
  event.preventDefault();
  return event.ctrlKey ? 'open' : 'rename';
}
