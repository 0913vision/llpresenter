import type {JSX, PointerEvent} from 'react';
import {singleLineName} from '@core/common/singleLineName';
import {useTooltip} from '../popups/Tooltip';

/** Whether an element's text is cut off with an ellipsis. */
export function isTruncated(element: HTMLElement): boolean {
  return (
    element.scrollWidth > element.clientWidth ||
    element.scrollHeight > element.clientHeight
  );
}

/**
 * Text that ends in an ellipsis when it doesn't fit, and shows
 * the full text in a tooltip only then.
 */
export function TruncatedText({
  text,
  className,
  id,
}: {
  readonly text: string;
  readonly className?: string | undefined;
  readonly id?: string | undefined;
}): JSX.Element {
  const name = singleLineName(text);
  const {targetProps, tooltip} = useTooltip({text: name});
  const onPointerEnter = (event: PointerEvent<HTMLElement>): void => {
    if (isTruncated(event.currentTarget)) targetProps.onPointerEnter(event);
  };
  return (
    <span
      id={id}
      className={className}
      onPointerEnter={onPointerEnter}
      onPointerLeave={targetProps.onPointerLeave}
    >
      {name}
      {tooltip}
    </span>
  );
}
