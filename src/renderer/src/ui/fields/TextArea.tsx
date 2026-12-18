import {
  useImperativeHandle,
  useRef,
  type ComponentPropsWithRef,
  type JSX,
} from 'react';
import {classNames} from '../classNames';
import {useFieldReason} from './fieldFrame';
import {useTypedValue} from './typedValue';
import {titleTooltip, useTooltip, withTooltipProps} from '../popups/Tooltip';
import {useTextAreaResize, type TextAreaResize} from './useTextAreaResize';
import styles from './TextField.module.css';

export interface TextAreaProps extends Omit<
  ComponentPropsWithRef<'textarea'>,
  'value' | 'onChange' | 'title'
> {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly invalid?: boolean | undefined;
  readonly invalidReason?: string | undefined;
  /** Adds a vertical sizing grip with a caller-owned height. */
  readonly resize?: TextAreaResize | undefined;
  /** Tooltip text, such as the reason the field is disabled. */
  readonly title?: string | undefined;
}

/**
 * A multiline field for notes. It grows with its content from 72px and
 * scrolls inside past eight lines.
 */
export function TextArea({
  ref: externalRef,
  value,
  onChange,
  invalid = false,
  invalidReason,
  title,
  className,
  resize,
  style,
  'aria-describedby': describedBy,
  ...rest
}: TextAreaProps): JSX.Element {
  const reason = useFieldReason({
    invalid,
    reason: invalidReason,
    describedBy,
    title,
  });
  const {targetProps, tooltip} = useTooltip(titleTooltip(reason.tooltip));
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    externalRef,
    () => box.current,
    [],
  );
  const shown = useTypedValue(box, value);
  const sizing = useTextAreaResize(box, resize);
  const field = (
    <textarea
      {...rest}
      {...withTooltipProps(
        {...rest, 'aria-describedby': reason.describedBy},
        targetProps,
      )}
      ref={box}
      defaultValue={shown.initial}
      aria-invalid={invalid ? true : undefined}
      className={classNames(
        styles.textarea,
        sizing?.height !== undefined && styles.resizable,
        className,
      )}
      style={
        sizing === undefined
          ? style
          : sizing.height === undefined
            ? {
                ...style,
                maxHeight: `min(var(--textarea-content-max-height), ${sizing.maxHeight}px)`,
              }
            : {...style, height: sizing.height}
      }
      onChange={event => {
        onChange(event.target.value);
        shown.typed(event.target.value);
      }}
    />
  );
  return (
    <>
      {sizing === undefined ? (
        field
      ) : (
        <span className={styles.resizeFrame}>
          {field}
          <button
            type="button"
            className={styles.resizeGrip}
            {...sizing.grip}
          />
        </span>
      )}
      {reason.element}
      {tooltip}
    </>
  );
}
