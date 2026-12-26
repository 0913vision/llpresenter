import {
  createContext,
  useContext,
  useEffect,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import {createPortal} from 'react-dom';
import {layerContainer} from './layers';
import {orderFocusTarget} from '../lists/orderEntry';
import {modalStack} from './modalStack';
import styles from './Popover.module.css';

export const PopoverFocus = createContext<
  ((opener: HTMLElement | null) => void) | undefined
>(undefined);

/** A floating surface returns keyboard focus to the element active on opening. */
export function Popover({
  children,
  returnTo,
}: {
  readonly children: ReactNode;
  readonly returnTo?: HTMLElement | null | undefined;
}): JSX.Element {
  const [overModal] = useState(() => modalStack.isOpen);
  const [opener] = useState(() =>
    returnTo === undefined
      ? document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
      : returnTo,
  );
  const restore = useContext(PopoverFocus);
  useEffect(
    () => () => {
      const active = document.activeElement;
      if (active !== document.body && active?.isConnected) return;
      if (restore) restore(opener);
      else if (opener?.isConnected) {
        orderFocusTarget(opener).focus({preventScroll: true});
      }
    },
    [opener, restore],
  );
  return createPortal(
    overModal ? (
      <div className={styles.overModal} data-over-modal="">
        {children}
      </div>
    ) : (
      children
    ),
    layerContainer('popover'),
  );
}
