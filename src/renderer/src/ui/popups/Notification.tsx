import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type JSX,
  type MouseEvent,
} from 'react';
import {createPortal} from 'react-dom';
import {Button} from '../buttons/Button';
import {classNames} from '../classNames';
import {Icon} from '../Icon';
import {IconButton} from '../buttons/IconButton';
import {layerContainer} from './layers';
import type {Notice} from './notices';
import styles from './Notification.module.css';

/** How long an information card shows once nothing holds it. */
export const NOTICE_LIFETIME_MS = 6000;

/** How long the warning about one failed action shows, in milliseconds. */
export const PASSING_WARNING_LIFETIME_MS = 12_000;

const CARD_ICON_SIZE = 18;
const META_ARROW_SIZE = 12;
const CLOSE_LABEL = '알림 닫기';
const META_ARROW_LABEL = '에서';
const WARNING = '[data-state="warning"]';

function useHeld(): {
  readonly restoreFocus: () => void;
  readonly held: boolean;
  readonly holdProps: {
    readonly onPointerEnter: () => void;
    readonly onPointerLeave: () => void;
    readonly onFocus: (event: FocusEvent<HTMLElement>) => void;
    readonly onMouseDownCapture: (event: MouseEvent<HTMLElement>) => void;
    readonly onBlur: (event: FocusEvent<HTMLElement>) => void;
  };
} {
  const previousFocus = useRef<HTMLElement | null>(null);
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  return {
    restoreFocus: () => {
      if (focusInside && previousFocus.current?.isConnected) {
        orderFocusTarget(previousFocus.current).focus({preventScroll: true});
      }
    },
    held: pointerInside || focusInside,
    holdProps: {
      onPointerEnter: () => setPointerInside(true),
      onPointerLeave: () => setPointerInside(false),
      onFocus: event => {
        const prior = event.relatedTarget;
        if (!(prior instanceof Node && event.currentTarget.contains(prior))) {
          previousFocus.current = prior instanceof HTMLElement ? prior : null;
        }
        setFocusInside(true);
      },
      onMouseDownCapture: event => {
        if (event.target instanceof Element && event.target.closest('button')) {
          event.preventDefault();
        }
      },
      onBlur: event => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setFocusInside(false);
        }
      },
    },
  };
}

// NOTE(0913vision): The timer follows the notice object, so a notice that
// replaces a card with the same cause gets its full time again.
function useLifetime(notice: Notice, held: boolean, close: () => void): void {
  const expire = useEffectEvent(close);
  useEffect(() => {
    const lifetime = lifetimeOf(notice);
    if (lifetime === null || held) return undefined;
    const timer = setTimeout(expire, lifetime);
    return () => clearTimeout(timer);
  }, [notice, held]);
}

/**
 * How long a card shows before it closes by itself, or null when it stays: an
 * information card shows six seconds, the warning about one failed action
 * twelve, and a warning about a lasting problem stays until it is solved or
 * closed, so a failed lookup never keeps covering the song editor's 저장.
 */
function lifetimeOf(notice: Notice): number | null {
  if (notice.persistent) return null;
  if (notice.kind === 'info') return NOTICE_LIFETIME_MS;
  return notice.passing ? PASSING_WARNING_LIFETIME_MS : null;
}

/** A notice's state values, such as 모니터 3 → 창으로 표시 중. */
export function NoticeMeta({
  values,
}: {
  readonly values: readonly string[];
}): JSX.Element {
  return (
    <span className={styles.meta}>
      {values.map((value, index) => (
        <Fragment key={value}>
          {index === 0 ? null : (
            <span
              role="img"
              aria-label={META_ARROW_LABEL}
              className={styles.separator}
            >
              <Icon name="arrow" size={META_ARROW_SIZE} />
            </span>
          )}
          <span className={styles.value}>{value}</span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * One notification card. A warning stays until it is resolved or closed;
 * information closes after six seconds, counted again in full once the
 * pointer and focus leave it.
 */
export function NotificationCard({
  notice,
  onClose,
  onKeyboardClose,
}: {
  readonly notice: Notice;
  readonly onKeyboardClose?: (button: HTMLButtonElement) => void;
  readonly onClose: (key: string) => void;
}): JSX.Element {
  const titleId = useId();
  const {held, holdProps, restoreFocus} = useHeld();
  // NOTE(0913vision): Restore before the action can remove the card or open another surface.
  const activate =
    (action: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) restoreFocus();
      action();
    };
  useLifetime(notice, held, () => onClose(notice.key));
  const closeResolved = useEffectEvent(() => onClose(notice.key));
  useEffect(() => notice.subscribeUntilResolved?.(closeResolved), [notice]);
  const warning = notice.kind === 'warning';
  return (
    <section
      {...holdProps}
      role={warning ? 'alert' : 'status'}
      aria-labelledby={titleId}
      data-state={warning ? 'warning' : undefined}
      className={styles.card}
    >
      <Icon name={notice.icon} size={CARD_ICON_SIZE} className={styles.icon} />
      <div className={styles.body}>
        <div className={styles.text}>
          <div className={styles.head}>
            <span id={titleId} className={styles.title}>
              {notice.title}
            </span>
            <span className={styles.time}>{notice.time}</span>
          </div>
          {notice.detail === undefined ? null : (
            <NoticeMeta values={[notice.detail]} />
          )}
          {notice.meta === undefined ? null : (
            <NoticeMeta values={notice.meta} />
          )}
        </div>
        {notice.actions === undefined ? null : (
          <div className={styles.actions}>
            {notice.actions.map(action => (
              <Button
                key={action.label}
                icon={action.icon}
                onClick={activate(action.onSelect)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
      <IconButton
        icon="x"
        label={CLOSE_LABEL}
        className={styles.close}
        onClick={event => {
          if (event.detail === 0) {
            if (onKeyboardClose) onKeyboardClose(event.currentTarget);
            else restoreFocus();
          }
          onClose(notice.key);
        }}
      />
    </section>
  );
}

function warningStackHeight(stack: HTMLElement): number {
  const last = [...stack.querySelectorAll<HTMLElement>(WARNING)].at(-1);
  if (last === undefined) return 0;
  return (
    last.getBoundingClientRect().bottom - stack.getBoundingClientRect().top
  );
}

function useWarningHeight(
  report: ((height: number) => void) | undefined,
): (stack: HTMLDivElement | null) => void {
  const [stack, setStack] = useState<HTMLDivElement | null>(null);
  const lastHeight = useRef(0);
  const measure = useEffectEvent(() => {
    if (stack === null || report === undefined) return;
    const height = warningStackHeight(stack);
    if (height === lastHeight.current) return;
    lastHeight.current = height;
    report(height);
  });
  useLayoutEffect(() => {
    measure();
  });
  useEffect(() => {
    if (stack === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(stack);
    return () => observer.disconnect();
  }, [stack]);
  return setStack;
}

export interface NotificationStackProps {
  readonly fallbackFocus?: () => void;
  /**
   * The cards, newest first; build the list with `addNotice`. Keep each notice
   * object while its card shows: a new object starts its six seconds again.
   */
  readonly notices: readonly Notice[];
  /** The narrow window form: under the 40px toolbar, 360 wide. */
  readonly compact?: boolean | undefined;
  /** Closes a card: its close button, or the end of an information card. */
  readonly onClose: (key: string) => void;
  /**
   * Reports how far the lasting warning cards reach below the stack's top, so
   * the right column can move down by it plus 4px; 0 with no warning.
   */
  readonly onWarningHeightChange?: ((height: number) => void) | undefined;
}

/**
 * The notification cards over the right column (`ll-notice-stack`), in their
 * own layer above dialogs and the scrim. They never take focus.
 */
export function NotificationStack({
  notices,
  fallbackFocus,
  compact = false,
  onClose,
  onWarningHeightChange,
}: NotificationStackProps): JSX.Element {
  const stackRef = useWarningHeight(onWarningHeightChange);
  const origin = useRef<HTMLElement | null>(null);
  const focusAfterClose = (button: HTMLButtonElement) => {
    const stack = button.closest<HTMLElement>(`.${styles.stack}`);
    const buttons = Array.from(
      stack?.querySelectorAll<HTMLButtonElement>(`.${styles.close}`) ?? [],
    );
    const index = buttons.indexOf(button);
    const neighbor = buttons[index + 1] ?? buttons[index - 1];
    if (neighbor) {
      neighbor.focus({preventScroll: true});
      return;
    }
    if (
      origin.current?.isConnected &&
      !origin.current.closest('[hidden], [inert]') &&
      !(
        fallbackFocus &&
        origin.current.closest('[role="menubar"], [role="menu"]')
      )
    ) {
      orderFocusTarget(origin.current).focus({preventScroll: true});
    }
    if (document.activeElement === button) fallbackFocus?.();
  };
  return createPortal(
    <div
      ref={stackRef}
      onFocusCapture={event => {
        const prior = event.relatedTarget;
        if (prior instanceof Node && event.currentTarget.contains(prior)) {
          return;
        }
        origin.current =
          prior instanceof HTMLElement && prior !== document.body
            ? prior
            : null;
      }}
      className={classNames(styles.stack, compact && styles.compact)}
    >
      {notices.map(notice => (
        <NotificationCard
          key={notice.key}
          notice={notice}
          onClose={onClose}
          onKeyboardClose={focusAfterClose}
        />
      ))}
    </div>,
    layerContainer('notification'),
  );
}
