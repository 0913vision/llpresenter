import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import {MAX_TIMER_SECONDS, type Timer} from '@core/schema/tools/timers';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {localDateText, type TimerConfiguration} from '@core/timers';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {
  draftDurationText,
  draftTimerConfiguration,
  type TimerDraftKind,
} from './timerDraftFields';
import styles from './TimerTab.module.css';

function initialTime(
  kind: TimerConfiguration['kind'],
  timer: Timer | undefined,
): string {
  switch (kind) {
    case 'countdown':
      return timer?.kind === kind ? draftDurationText(timer.duration) : '05:00';
    case 'elapsed':
      return timer?.kind === kind ? draftDurationText(timer.start) : '00:00';
    case 'countdownTo':
      return timer?.kind === kind
        ? `${timer.date ?? localDateText(new Date())} ${timer.time}`
        : `${localDateText(new Date())} 12:00`;
    case 'clock':
      return '';
  }
}

interface TimerDraftEditorProps {
  readonly timer?: Timer | undefined;
  readonly name: string;
  readonly kind?: TimerDraftKind | undefined;
  readonly locked: boolean;
  readonly returnTo?: HTMLElement | undefined;
  readonly onSave: (
    name: string,
    configuration: TimerConfiguration,
  ) => Promise<boolean>;
  readonly onClose: () => void;
}

/** Replaces the name and value in a compact timer row during editing. */
export function TimerDraftEditor({
  timer,
  name: initialName,
  kind: requestedKind,
  locked,
  returnTo,
  onSave,
  onClose,
}: TimerDraftEditorProps): JSX.Element {
  const kind = requestedKind ?? timer?.kind ?? 'countdown';
  const [name, setName] = useState(initialName);
  const [originalTime] = useState(() => initialTime(kind, timer));
  const [time, setTime] = useState(originalTime);
  const form = useRef<HTMLFormElement>(null);
  const pending = useRef(false);
  const overrun =
    timer?.kind === 'countdown' || timer?.kind === 'countdownTo'
      ? (timer.overrun ?? true)
      : true;
  const {configuration, reason} = draftTimerConfiguration(kind, time, overrun);
  const trimmedName = name.trim();
  const nameReason =
    trimmedName === ''
      ? '타이머 이름을 입력하십시오.'
      : trimmedName.length > NAME_LIMIT
        ? '타이머 이름을 줄이십시오.'
        : undefined;
  const close = (restoreFocus: boolean): void => {
    if (restoreFocus && form.current?.contains(document.activeElement)) {
      (returnTo ?? form.current.closest<HTMLElement>('[role="group"]'))?.focus({
        preventScroll: true,
      });
    }
    onClose();
  };
  const save = (restoreFocus: boolean): void => {
    if (locked || pending.current || !configuration || nameReason) return;
    if (
      kind === timer?.kind &&
      trimmedName === timer.name &&
      time === originalTime
    ) {
      close(restoreFocus);
      return;
    }
    pending.current = true;
    onSave(trimmedName, configuration)
      .then(saved => {
        pending.current = false;
        if (saved) close(restoreFocus);
      })
      .catch((cause: unknown) => {
        pending.current = false;
        console.error('Timer draft save failed:', cause);
      });
  };
  const outsideSave = useEffectEvent(save);
  useEffect(() => {
    const controller = new AbortController();
    document.addEventListener(
      'pointerdown',
      event => {
        const target = event.target;
        if (target instanceof Element && !form.current?.contains(target)) {
          outsideSave(false);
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
      if (!pending.current) close(true);
    } else if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement
    ) {
      event.preventDefault();
      event.stopPropagation();
      save(true);
    }
  };
  const stepTime = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (
      isComposing(event) ||
      hasModifier(event) ||
      (configuration?.kind !== 'countdown' && configuration?.kind !== 'elapsed')
    ) {
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    if (locked) return;
    const seconds =
      configuration.kind === 'countdown'
        ? configuration.duration
        : configuration.start;
    const step = event.key === 'ArrowUp' ? 1 : -1;
    setTime(
      draftDurationText(
        Math.min(
          MAX_TIMER_SECONDS,
          Math.max(kind === 'elapsed' ? 0 : 1, seconds + step),
        ),
      ),
    );
  };
  return (
    <form
      ref={form}
      className={styles.inlineEditor}
      aria-label={timer ? '타이머 수정' : '타이머 추가'}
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
          block
          size="sm"
          numeric
          aria-label="시간"
          value={time}
          onChange={setTime}
          className={kind === 'countdownTo' ? undefined : styles.timeField}
          readOnly={locked}
          placeholder={kind === 'countdownTo' ? 'YYYY-MM-DD HH:mm' : 'mm:ss'}
          invalid={reason !== undefined}
          invalidReason={reason}
          onKeyDown={stepTime}
        />
      )}
    </form>
  );
}
