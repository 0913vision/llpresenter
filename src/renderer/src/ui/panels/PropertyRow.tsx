import {useId, type JSX, type MouseEvent, type ReactNode} from 'react';
import {classNames} from '../classNames';
import {Icon} from '../Icon';
import {Checkbox, type CheckboxProps} from '../choices/Checkbox';
import {TruncatedText} from '../text/TruncatedText';
import styles from './PropertyRow.module.css';

const GROUP_ICON_SIZE = 12;
const VALUE_ICON_SIZE = 14;
const LABELABLE = 'button, input, meter, output, progress, select, textarea';
const TAB_STOP =
  '[tabindex="0"], button:not([tabindex^="-"]), input:not([tabindex^="-"]), select, textarea';

/** Where the rows sit: a property panel (name 84) or a window (name 168). */
export type PropertiesPlacement = 'panel' | 'window';

/**
 * The property field of one panel or window. Its placement sets the name cell
 * width and the row height for every row inside.
 */
export function Properties({
  placement = 'panel',
  className,
  children,
}: {
  readonly placement?: PropertiesPlacement | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <div
      className={classNames(
        styles.properties,
        placement === 'window' && styles.window,
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Two columns of property groups, as in the 테마 element properties. */
export function PropertyColumns({
  children,
  responsive = false,
}: {
  readonly children: ReactNode;
  /** Stacks rows when two numeric controls would be narrower than their token. */
  readonly responsive?: boolean;
}): JSX.Element {
  return (
    <div
      className={classNames(styles.columns, responsive && styles.responsive)}
    >
      {children}
    </div>
  );
}

/** A named group of rows with a line below it. */
export function PropertyGroup({
  title,
  icon,
  action,
  children,
}: {
  /** One or two words, such as 이번 예배 or 안정성; none for a page's lead rows. */
  readonly title?: string | undefined;
  /** A 12px icon before the title, such as `note` for 메모. */
  readonly icon?: string | undefined;
  /** A small control at the right end of the title. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}): JSX.Element {
  const titleId = useId();
  return (
    <div
      role="group"
      aria-labelledby={title === undefined ? undefined : titleId}
      className={styles.group}
    >
      {title === undefined ? null : (
        <p id={titleId} className={styles.groupTitle}>
          {icon === undefined ? null : (
            <Icon name={icon} size={GROUP_ICON_SIZE} />
          )}
          {title}
          {action === undefined ? null : (
            <span className={styles.action}>{action}</span>
          )}
        </p>
      )}
      {children}
    </div>
  );
}

/** A control that the title of its group names, over the whole row. */
export function PropertyControl({
  children,
}: {
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <div className={styles.row}>
      <span className={styles.control}>{children}</span>
    </div>
  );
}

/** The ids that tie a row's name to its control. */
export interface PropertyControlIds {
  /**
   * The id of the control. The name's `for` points at it, so a click on the
   * name focuses or presses a field or button.
   */
  readonly controlId: string;
  /**
   * The id of the name, for the `aria-labelledby` of a group control such as
   * a segmented control, which takes `controlId` as its own id. A click on
   * the name then focuses the group's Tab stop.
   */
  readonly labelId: string;
}

export interface PropertyRowProps {
  /** A short noun, such as 배경 or 연결이 끊기면. */
  readonly label: string;
  /** Draws the control with the ids that tie it to the name. */
  readonly children: (ids: PropertyControlIds) => ReactNode;
  /** Aligns the name with the first line of a multi-line control. */
  readonly alignTop?: boolean | undefined;
}

function focusGroupControl(
  event: MouseEvent<HTMLLabelElement>,
  controlId: string,
): void {
  const control = event.currentTarget.ownerDocument.getElementById(controlId);
  if (control === null || control.matches(LABELABLE)) return;
  event.preventDefault();
  control.querySelector<HTMLElement>(TAB_STOP)?.focus();
}

/** One name and one control side by side. */
export function PropertyRow({
  label,
  children,
  alignTop = false,
}: PropertyRowProps): JSX.Element {
  const controlId = useId();
  const labelId = useId();
  return (
    <div className={classNames(styles.row, alignTop && styles.top)}>
      <label
        id={labelId}
        htmlFor={controlId}
        className={styles.label}
        onClick={event => focusGroupControl(event, controlId)}
      >
        {label}
      </label>
      <span className={styles.control}>{children({controlId, labelId})}</span>
    </div>
  );
}

export interface PropertyCheckRowProps extends Pick<
  CheckboxProps,
  'checked' | 'disabled' | 'onChange'
> {
  readonly label: string;
  readonly title?: string | undefined;
  readonly children?: ReactNode;
}

/** A checkbox and its name in a property field. */
export function PropertyCheckbox({
  label,
  ...checkbox
}: Omit<PropertyCheckRowProps, 'children'>): JSX.Element {
  const labelId = useId();
  return (
    <label className={styles.checkLabel}>
      <Checkbox {...checkbox} aria-labelledby={labelId} />
      <span id={labelId}>{label}</span>
    </label>
  );
}

/** A checkbox and its name start together in the value column. */
export function PropertyCheckRow({
  label,
  children,
  ...checkbox
}: PropertyCheckRowProps): JSX.Element {
  return (
    <div className={styles.row}>
      <div className={classNames(styles.control, styles.checkControl)}>
        <PropertyCheckbox label={label} {...checkbox} />
        {children}
      </div>
    </div>
  );
}

export interface PropertyValueProps {
  readonly label: string;
  /** The read-only value with its unit, such as 60Hz or 1.0.0. */
  readonly value: string | JSX.Element | null;
  /** Lets a long value wrap and puts the actions below it when needed. */
  readonly wrap?: boolean | undefined;
  /** Gives a long label the full row width above the value. */
  readonly stacked?: boolean | undefined;
  /** A 14px icon before the value, such as `link` for the source song. */
  readonly icon?: string | undefined;
  /** Draws a value that reads like a name in `text`. */
  readonly primary?: boolean | undefined;
  /** Extra information after the value, such as 60Hz after a resolution. */
  readonly meta?: string | undefined;
  /** An sm button at the right end, such as 라이브러리 곡 열기. */
  readonly action?: ReactNode;
}

/** A row with a name and a read-only value. */
export function PropertyValue({
  label,
  value,
  icon,
  wrap = false,
  stacked = false,
  primary = false,
  meta,
  action,
}: PropertyValueProps): JSX.Element {
  const labelId = useId();
  return (
    <div
      className={classNames(
        styles.row,
        wrap && styles.wrappedRow,
        stacked && styles.stackedRow,
      )}
      role="group"
      aria-labelledby={labelId}
    >
      <span id={labelId} className={styles.label}>
        {label}
      </span>
      <span className={classNames(styles.control, wrap && styles.wrap)}>
        <span className={classNames(styles.value, primary && styles.primary)}>
          {icon === undefined ? null : (
            <Icon
              name={icon}
              size={VALUE_ICON_SIZE}
              className={styles.valueIcon}
            />
          )}
          {typeof value !== 'string' ? (
            value
          ) : wrap ? (
            <span className={styles.wrappedText}>{value}</span>
          ) : (
            <TruncatedText text={value} className={styles.valueText} />
          )}
        </span>
        {meta === undefined ? null : (
          <span className={styles.meta}>{meta}</span>
        )}
        {action === undefined ? null : (
          <span className={styles.action}>{action}</span>
        )}
      </span>
    </div>
  );
}
