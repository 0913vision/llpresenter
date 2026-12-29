import {useEffect, useLayoutEffect, useRef, type JSX} from 'react';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {Icon} from '@renderer/ui/Icon';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import type {Notice} from '@renderer/ui/popups/notices';
import {openOnArrowDown} from '@renderer/ui/menus/menuButton';
import {useButtonPress} from '@renderer/ui/buttons/press';
import {
  isHiddenWorkspace,
  onWorkspaceVisible,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';
import {useServicePickerMenu} from './useServicePickerMenu';
import {
  onServicePickerRequest,
  takePendingServicePicker,
} from './servicePickerRequests';
import styles from './ServiceOrderHeader.module.css';
import {useShow} from '@renderer/session/show/showStore';

const CHEVRON_SIZE = 12;

function logProblem(notice: Notice): void {
  console.error('Service picker failed:', notice.key);
}

/** The chosen service and its service picker. */
export function ServiceOrderHeader({
  onProblem = logProblem,
  restoreFocus,
}: {
  readonly restoreFocus?:
    ((previousFocus: HTMLElement | null) => void) | undefined;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const picker = useServicePickerMenu(onProblem, restoreFocus);
  const name = useShow(view =>
    view.serviceId === null ? null : view.serviceName,
  );
  const disabled = window.llp === undefined || picker.busy;
  const button = useRef<HTMLButtonElement>(null);
  const openHere = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    openHere.current = () => {
      const title = button.current;
      if (title === null || disabled) return false;
      if (isHiddenWorkspace(workspaceFrame(title))) return false;
      picker.openAt(title);
      return true;
    };
  });
  useEffect(() => {
    const title = button.current;
    const stopRequests = onServicePickerRequest(() => openHere.current());
    const stopVisible = onWorkspaceVisible(
      title === null ? null : workspaceFrame(title),
      () => {
        if (takePendingServicePicker()) openHere.current();
      },
    );
    return () => {
      stopRequests();
      stopVisible();
    };
  }, []);
  const press = useButtonPress<HTMLButtonElement>({
    disabled,
    onPress: event => {
      picker.toggleAt(event.currentTarget);
    },
    onKeyDown: event =>
      openOnArrowDown(event, {
        expanded: picker.open,
        disabled,
        onExpandedChange: () => {
          picker.toggleAt(event.currentTarget);
        },
      }),
  });
  return (
    <>
      <span data-rename-row="" style={{display: 'contents'}}>
        {picker.nameEditor ?? (
          <button
            data-rename-target=""
            ref={button}
            type="button"
            className={styles.heading}
            aria-haspopup="menu"
            aria-expanded={picker.open}
            aria-busy={picker.busy}
            disabled={window.llp === undefined}
            aria-disabled={picker.busy || undefined}
            {...press}
          >
            <TruncatedText text={name ?? '예배 순서'} className={styles.name} />
            {name === null ? null : (
              <Icon
                name="down"
                size={CHEVRON_SIZE}
                className={styles.chevron}
              />
            )}
          </button>
        )}
      </span>
      {picker.busy ? <DelayedBusyMark label="예배 여는 중" /> : null}
      {picker.overlays}
    </>
  );
}
