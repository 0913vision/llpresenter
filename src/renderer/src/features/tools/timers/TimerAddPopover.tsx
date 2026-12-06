import type {JSX} from 'react';
import {useChoicePopup} from '@renderer/ui/choices/useChoicePopup';
import {Popover} from '@renderer/ui/popups/Popover';
import type {TimerConfiguration} from '@core/timers';
import {TimerDraftEditor} from './TimerDraftEditor';
import styles from './TimerTab.module.css';

/** The single-column add popover anchored to the timer footer button. */
export function TimerAddPopover({
  anchor,
  locked,
  onSave,
  onClose,
}: {
  readonly anchor: HTMLButtonElement;
  readonly locked: boolean;
  readonly onSave: (
    name: string,
    configuration: TimerConfiguration,
  ) => Promise<boolean>;
  readonly onClose: () => void;
}): JSX.Element {
  const {surface} = useChoicePopup({anchor, onClose, onEscape: onClose});
  return (
    <Popover returnTo={anchor}>
      <div
        className={styles.addPopover}
        role="dialog"
        aria-label="타이머 추가"
        ref={surface}
      >
        <TimerDraftEditor
          layout="popover"
          locked={locked}
          onSave={onSave}
          onClose={onClose}
        />
      </div>
    </Popover>
  );
}
