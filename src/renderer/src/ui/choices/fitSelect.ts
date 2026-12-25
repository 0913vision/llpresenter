import {placeFloating} from '../popups/floating';
import {viewportSize, WINDOW_EDGE} from '../popups/placement';

/** Joins a list to its field before paint. */
export function fitSelect(
  element: HTMLElement,
  trigger: HTMLElement,
  fixedWidth = false,
): void {
  const box = trigger.getBoundingClientRect();
  const viewport = viewportSize();
  const below = viewport.height - box.bottom - WINDOW_EDGE;
  const above = box.top - WINDOW_EDGE;
  const flip = below < 5 * box.height + 1 && above > below;
  const direction = flip ? 'above' : 'below';
  trigger.dataset.selectDirection = direction;
  element.dataset.selectDirection = direction;
  const {style} = element;
  style.setProperty('--select-row-height', `${box.height}px`);
  const value = trigger.querySelector<HTMLElement>('[data-select-value]');
  const inset = value ? value.getBoundingClientRect().left - box.left : 0;
  style.setProperty('--select-text-inset', `${Math.max(0, inset - 1)}px`);
  style.minWidth = `${box.width}px`;
  style.maxWidth = `${fixedWidth ? box.width : viewport.width - box.left}px`;
  style.maxHeight = `${Math.max(0, Math.min(10 * box.height + 1, flip ? above : below))}px`;
  placeFloating(element, ({height}) => ({
    x: box.left,
    y: flip ? box.top - height : box.bottom,
  }));
}
