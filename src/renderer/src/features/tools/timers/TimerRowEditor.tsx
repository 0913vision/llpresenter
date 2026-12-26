import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type {Timer} from '@core/schema/tools/timers';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {
  localDateText,
  parseTimerField,
  stepTimerTime,
  timerFieldText,
  type TimerConfiguration,
} from '@core/timers';
import styles from './TimerTab.module.css';

function initialTime(
  kind: TimerConfiguration['kind'],
  timer: Timer | undefined,
): string {
  switch (kind) {
    case 'countdown':
      return timer?.kind === kind ? timerFieldText(timer.duration) : '05:00';
    case 'elapsed':
      return timer?.kind === kind ? timerFieldText(timer.start) : '00:00';
    case 'countdownTo':
      return timer?.kind === kind ? timer.time : '12:00';
    case 'clock':
      return '';
  }
}

interface TimerRowEditorProps {
  readonly timer?: Timer | undefined;
  readonly name: string;
  readonly kind?: TimerConfiguration['kind'] | undefined;
  readonly locked: boolean;
  readonly onSave: (
    name: string,
    configuration: TimerConfiguration | undefined,
  ) => Promise<boolean>;
  readonly onClose: () => void;
}

/** Replaces the name and value in a compact timer row during editing. */
export function TimerRowEditor({
  timer,
  name: initialName,
  kind: requestedKind,
  locked,
  onSave,
  onClose,
}: TimerRowEditorProps): JSX.Element {
  const kind = requestedKind ?? timer?.kind ?? 'countdown';
  const [name, setName] = useState(initialName);
  const [originalTime] = useState(() => initialTime(kind, timer));
  const [time, setTime] = useState(originalTime);
  const lastValidTime = useRef(originalTime);
  const [date] = useState(
    () =>
      (timer?.kind === 'countdownTo' ? timer.date : undefined) ??
      localDateText(new Date()),
  );
  const form = useRef<HTMLFormElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const timeField = useRef<HTMLInputElement>(null);
  const pendingStep = useRef<ReturnType<typeof stepTimerTime> | null>(null);
  const pending = useRef(false);
  const overrun =
    timer?.kind === 'countdown' || timer?.kind === 'countdownTo'
      ? (timer.overrun ?? true)
      : true;
  const parse = (value: string) =>
    parseTimerField(kind, value, {date, overrun});
  const {reason} = parse(time);
  const changeTime = (value: string): void => {
    if (parse(value).configuration) lastValidTime.current = value;
    setTime(value);
  };
  const trimmedName = name.trim();
  const nameReason =
    trimmedName === ''
      ? '타이머 이름을 입력하십시오.'
      : trimmedName.length > NAME_LIMIT
        ? '타이머 이름을 줄이십시오.'
        : undefined;
  const close = (restoreFocus: boolean): void => {
    if (restoreFocus && form.current?.contains(document.activeElement)) {
      restoreWorkspaceFocus({
        tab: 'show',
        previousFocus: previousFocus.current,
      });
    }
    onClose();
  };
  const save = (restoreFocus: boolean): void => {
    if (locked || pending.current || nameReason) return;
    if (reason && restoreFocus) return;
    const value = lastValidTime.current;
    const timeUnchanged = kind === timer?.kind && value === originalTime;
    const {configuration} = parse(value);
    if (timeUnchanged && trimmedName === timer.name) {
      close(restoreFocus);
      return;
    }
    if (!timeUnchanged && !configuration) return;
    pending.current = true;
    onSave(trimmedName, timeUnchanged ? undefined : configuration)
      .then(saved => {
        pending.current = false;
        if (saved) close(restoreFocus);
      })
      .catch((cause: unknown) => {
        pending.current = false;
        console.error('Timer row save failed:', cause);
      });
  };
  const outsideSave = useEffectEvent(() => {
    if (reason && !timer) {
      close(false);
    } else {
      save(false);
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    document.addEventListener(
      'pointerdown',
      event => {
        const target = event.target;
        if (target instanceof Element && !form.current?.contains(target)) {
          outsideSave();
        }
      },
      {capture: true, signal: controller.signal},
    );
    return () => controller.abort();
  }, []);
  const keyboard = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (isComposing(event) || hasModifier(event) || event.defaultPrevented) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!pending.current) {
        if (reason) setTime(lastValidTime.current);
        close(true);
      }
    } else if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement
    ) {
      event.preventDefault();
      event.stopPropagation();
      save(true);
    }
  };
  const stepTime = (input: HTMLInputElement, direction: 1 | -1): boolean => {
    if (locked || input.selectionStart === null) return false;
    const field = pendingStep.current ?? {
      text: input.value,
      caret: input.selectionStart,
    };
    const {configuration} = parseTimerField(kind, field.text, {
      date,
      overrun,
    });
    if (!configuration || configuration.kind === 'clock') return false;
    const next = stepTimerTime(configuration, field, direction);
    if (next.text === time) {
      pendingStep.current = null;
      input.setSelectionRange(next.caret, next.caret);
    } else {
      pendingStep.current = next;
    }
    changeTime(next.text);
    return true;
  };
  useLayoutEffect(() => {
    const step = pendingStep.current;
    if (step?.text !== time) return;
    pendingStep.current = null;
    timeField.current?.setSelectionRange(step.caret, step.caret);
  }, [time]);
  const wheel = useEffectEvent((event: WheelEvent, input: HTMLInputElement) => {
    if (
      input !== document.activeElement ||
      hasModifier(event) ||
      event.deltaY === 0
    ) {
      return;
    }
    if (stepTime(input, event.deltaY < 0 ? 1 : -1)) event.preventDefault();
  });
  useEffect(() => {
    const input = timeField.current;
    if (!input) return undefined;
    const listener = (event: WheelEvent): void => wheel(event, input);
    input.addEventListener('wheel', listener, {passive: false});
    return () => input.removeEventListener('wheel', listener);
  }, [kind]);
  const stepOnKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event) || hasModifier(event)) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (stepTime(event.currentTarget, event.key === 'ArrowUp' ? 1 : -1)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  return (
    <form
      ref={form}
      className={styles.inlineEditor}
      aria-label={timer ? '타이머 수정' : '새 타이머'}
      onFocusCapture={event => {
        const prior = event.relatedTarget;
        if (
          prior instanceof HTMLElement &&
          event.currentTarget.contains(prior)
        ) {
          return;
        }
        // NOTE(0913vision): Returning to the add button would let Space
        // open another timer instead of advancing the slides.
        previousFocus.current =
          prior instanceof HTMLElement && !prior.closest('footer')
            ? prior
            : null;
      }}
      onKeyDown={keyboard}
      onSubmit={event => {
        event.preventDefault();
        save(true);
      }}
    >
      <TextField
        block
        size="sm"
        aria-label="이름"
        value={name}
        onChange={setName}
        className={styles.nameField}
        autoFocus
        onFocus={event => event.currentTarget.select()}
        maxLength={NAME_LIMIT}
        readOnly={locked}
        invalid={nameReason !== undefined}
        invalidReason={nameReason}
      />
      {kind === 'clock' ? null : (
        <TextField
          ref={timeField}
          block
          size="sm"
          numeric
          aria-label="시간"
          value={time}
          onChange={changeTime}
          onFocus={event => event.currentTarget.select()}
          onBlur={() => setTime(lastValidTime.current)}
          className={styles.timeField}
          readOnly={locked}
          placeholder={kind === 'countdownTo' ? 'HH:mm' : 'mm:ss'}
          invalid={reason !== undefined}
          invalidReason={reason}
          onKeyDown={stepOnKey}
        />
      )}
    </form>
  );
}
