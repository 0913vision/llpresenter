import {
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type JSX,
  type KeyboardEvent,
} from 'react';
import {clamp, type NumberRange} from '@core/common/range';
import {flushSync} from 'react-dom';
import {classNames} from '../classNames';
import {onShortcutCommit} from './commitDraft';
import {FieldFrame, useFieldReason} from './fieldFrame';
import {PropertyHistory} from './propertyHistory';
import {isComposing} from './ime';
import {useTypedValue} from './typedValue';
import {hasModifier} from '../keys/modifierKeys';
import {
  formatNumberText,
  parseNumberText,
  roundNumberToStep,
  stepNumber,
} from './numberText';
import styles from './TextField.module.css';

export interface NumberFieldProps extends Omit<
  ComponentPropsWithoutRef<'input'>,
  | 'value'
  | 'onChange'
  | 'size'
  | 'type'
  | 'className'
  | 'title'
  | 'min'
  | 'max'
  | 'step'
> {
  readonly value: number;
  readonly onChange: (value: number) => void;
  /** Called when an empty draft is committed to clear an optional setting. */
  readonly onClear?: (() => void) | undefined;
  readonly min: number;
  readonly max: number;
  /** The change for one press of the up or down arrow. Defaults to 1. */
  readonly step?: number | undefined;
  /**
   * The change with Shift; defaults to ten times step. Use a whole multiple
   * of step.
   */
  readonly largeStep?: number | undefined;
  readonly formatValue?: (value: number) => string;
  /** Defaults to rounding committed values to a whole step. */
  readonly rounding?: 'step' | 'none';
  /** `commit` buffers typing until Enter or blur; Escape cancels it. */
  readonly updateOn?: 'change' | 'commit' | undefined;
  /** Where focus goes after Escape in a commit-mode field. */
  readonly onEscape?: (() => void) | undefined;
  /** A unit drawn outside the field, such as 개 or 줄. */
  readonly unit?: string | undefined;
  /** A unit that is part of the value, such as `%`. */
  readonly suffix?: string | undefined;
  readonly invalid?: boolean | undefined;
  readonly invalidReason?: string | undefined;
  /** Tooltip text, such as the reason the field is disabled. */
  readonly title?: string | undefined;
  readonly className?: string | undefined;
}

const DEFAULT_LARGE_STEP_MULTIPLIER = 10;

const arrowSteps: Readonly<Record<string, 1 | -1>> = {
  ArrowUp: 1,
  ArrowDown: -1,
};

/**
 * A number field. The up and down arrows change the value by one step, or by
 * largeStep with Shift. Enter and blur clamp typed values to the range,
 * rounding to a whole step unless rounding is `none`.
 */
export function NumberField({
  value,
  onChange,
  onClear,
  min,
  max,
  step = 1,
  largeStep = roundNumberToStep(step * DEFAULT_LARGE_STEP_MULTIPLIER, step),
  updateOn = 'change',
  formatValue,
  rounding = 'step',
  unit,
  suffix = '',
  invalid = false,
  invalidReason,
  title,
  className,
  onBlur,
  onKeyDown,
  onEscape: escape,
  readOnly = false,
  'aria-describedby': describedBy,
  ...rest
}: NumberFieldProps): JSX.Element {
  const history = useContext(PropertyHistory);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const reason = useFieldReason({
    invalid,
    reason: invalidReason,
    describedBy,
    title,
  });
  const onEscape = escape ?? history?.focus;
  const range: NumberRange = {min, max};
  const shown =
    formatValue === undefined
      ? formatNumberText(value, suffix, step)
      : `${formatValue(value)}${suffix}`;
  const snap = (number: number): number =>
    rounding === 'step' ? roundNumberToStep(number, step) : number;

  const report = (next: number): void => {
    if (next !== value) onChange(next);
  };

  const type = (text: string): void => {
    setDraft(text);
    const typed = parseNumberText(text, suffix);
    if (
      updateOn === 'change' &&
      typed !== undefined &&
      clamp(typed, range) === typed
    ) {
      report(typed);
    }
  };

  const commit = (): void => {
    if (draft === null) return;
    const typed = parseNumberText(draft, suffix);
    if (typed !== undefined) {
      report(clamp(snap(typed), range));
    } else if (draft.trim() === '') {
      onClear?.();
    }
    setDraft(null);
  };

  const commitForShortcut = useEffectEvent(() => {
    if (!readOnly && draft !== null) flushSync(() => commit());
  });
  useEffect(() => {
    const input = inputRef.current;
    return input === null
      ? undefined
      : onShortcutCommit(input, commitForShortcut);
  }, []);

  const stepBy = (direction: 1 | -1, increment: number): void => {
    const base =
      draft === null ? value : (parseNumberText(draft, suffix) ?? value);
    const snapped = snap(base);
    report(stepNumber(snapped, {step: increment, steps: direction, range}));
    setDraft(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (isComposing(event)) return;
    if (
      hasModifier(event) &&
      (event.key === 'Enter' || event.key === 'Escape')
    ) {
      return;
    }
    if (
      event.key === 'Escape' &&
      updateOn === 'commit' &&
      (onEscape !== undefined || (!readOnly && draft !== null))
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (draft !== null && history !== null) {
        setDraft(null);
      } else if (onEscape === undefined) {
        setDraft(null);
      } else {
        flushSync(() => setDraft(null));
        onEscape();
      }
      return;
    }
    if (readOnly) return;
    if (event.key === 'Enter') {
      if (updateOn === 'commit') event.preventDefault();
      commit();
      return;
    }
    const direction = arrowSteps[event.key];
    if (
      direction === undefined ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return;
    }
    event.preventDefault();
    const increment = event.shiftKey ? largeStep : step;
    if (history === null || draft !== null) stepBy(direction, increment);
    else {
      history.steps.step(event.currentTarget, () =>
        stepBy(direction, increment),
      );
    }
  };

  const typedText = useTypedValue(inputRef, draft ?? shown);
  const inside = document.documentElement.matches(
    '.draft-controls-a, .draft-controls-b, .draft-controls-c',
  );
  const unitLabel =
    unit === undefined ? null : <span className={styles.unit}>{unit}</span>;

  const field = (
    <FieldFrame
      className={classNames(styles.field, styles.number, className)}
      title={reason.tooltip}
      inputRef={inputRef}
    >
      <input
        {...rest}
        ref={inputRef}
        data-property-field={history !== null ? '' : undefined}
        data-property-draft={
          history !== null && draft !== null ? '' : undefined
        }
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={shown}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={reason.describedBy}
        readOnly={readOnly}
        defaultValue={typedText.initial}
        className={styles.input}
        onChange={event => {
          type(event.target.value);
          typedText.typed(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        onBlur={event => {
          commit();
          onBlur?.(event);
        }}
      />
      {inside && unitLabel}
      {reason.element}
    </FieldFrame>
  );

  if (unit === undefined || inside) return field;
  return (
    <span className={styles.numberRow}>
      {field}
      {unitLabel}
    </span>
  );
}
