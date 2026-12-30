import {useState, type JSX} from 'react';
import {createPortal} from 'react-dom';
import {placeFloating} from './floating';
import {layerContainer} from './layers';
import {modalStack} from './modalStack';
import {placeTooltip, viewportSize} from './placement';
import bubbleStyles from './FieldBubble.module.css';
import styles from './Tooltip.module.css';

/**
 * The reason a field refuses what it holds, in a bubble under the field at
 * once and for as long as the field has focus, where a tooltip would wait for
 * the pointer and close at the next key.
 */
export function FieldBubble({
  target,
  text,
  alignment = 'auto',
}: {
  readonly target: HTMLElement | null;
  readonly alignment?: 'auto' | 'end';
  /** The reason; nothing shows when it is `undefined`. */
  readonly text: string | undefined;
}): JSX.Element | null {
  if (target === null || text === undefined) return null;
  return createPortal(
    <BubbleSurface target={target} text={text} alignment={alignment} />,
    layerContainer('tooltip'),
  );
}

function BubbleSurface({
  target,
  text,
  alignment,
}: {
  readonly target: HTMLElement;
  readonly text: string;
  readonly alignment: 'auto' | 'end';
}): JSX.Element {
  const [overModal] = useState(() => modalStack.isOpen);
  // NOTE(0913vision): A new function each render places the bubble again as
  // the field widens with what is typed.
  const place = (element: HTMLElement | null): void => {
    if (element === null) return;
    const anchor = target.getBoundingClientRect();
    if (alignment === 'end') {
      element.style.maxWidth = `${anchor.width}px`;
    }
    placeFloating(element, size =>
      placeTooltip(
        {
          left: anchor.left,
          top: anchor.top,
          width: anchor.width,
          height: anchor.height,
          alignment,
        },
        size,
        viewportSize(),
      ),
    );
  };
  return (
    <div
      ref={place}
      aria-hidden
      className={`${styles.tooltip} ${bubbleStyles.bubble}`}
      data-field-bubble=""
      data-over-modal={overModal ? '' : undefined}
    >
      {text}
    </div>
  );
}
