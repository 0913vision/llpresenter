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
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {isInPopoverOrDialog} from '@renderer/ui/popups/layers';
import {draftDurationText, draftTimerConfiguration} from './timerDraftFields';
import styles from './TimerTab.module.css';

const KINDS = [
  {value: 'countdown', label: '카운트다운'},
  {value: 'countdownTo', label: '시각까지'},
  {value: 'elapsed', label: '경과'},
] as const;
const EXISTING_CLOCK_KINDS = [
  ...KINDS,
  {value: 'clock', label: '시계'},
] as const;
const DEFAULT_NAME = '새 타이머';

function initialTimes(
  timer: Timer | undefined,
): Record<TimerConfiguration['kind'], string> {
  const date = timer?.kind === 'countdownTo' ? timer.date : undefined;
  return {
    countdown:
      timer?.kind === 'countdown' ? draftDurationText(timer.duration) : '05:00',
    elapsed:
      timer?.kind === 'elapsed' ? draftDurationText(timer.start) : '00:00',
    countdownTo: `${date ?? localDateText(new Date())} ${timer?.kind === 'countdownTo' ? timer.time : '12:00'}`,
    clock: '',
  };
}

interface TimerDraftEditorProps {
  readonly layout: 'inline' | 'popover';
  readonly timer?: Timer | undefined;
  readonly locked: boolean;
  readonly returnTo?: HTMLElement | undefined;
  readonly onSave: (
    name: string,
    configuration: TimerConfiguration,
  ) => Promise<boolean>;
  readonly onClose: () => void;
}

/** The compact fields shared by the in-row and popover timer editors. */
export function TimerDraftEditor({
  layout,
  timer,
  locked,
  returnTo,
  onSave,
  onClose,
}: TimerDraftEditorProps): JSX.Element {
  const inline = layout === 'inline';
  const [name, setName] = useState(timer?.name ?? DEFAULT_NAME);
  const [kind, setKind] = useState<TimerConfiguration['kind']>(
    timer?.kind ?? 'countdown',
  );
  const [times, setTimes] = useState(() => initialTimes(timer));
  const form = useRef<HTMLFormElement>(null);
  const pending = useRef(false);
  const overrun =
    timer?.kind === 'countdown' || timer?.kind === 'countdownTo'
      ? (timer.overrun ?? true)
      : true;
  const {configuration, reason} = draftTimerConfiguration(
    kind,
    times[kind],
    overrun,
  );
  const trimmedName = name.trim();
  const nameReason =
    trimmedName === ''
      ? '타이머 이름을 입력하십시오.'
      : trimmedName.length > NAME_LIMIT
        ? '타이머 이름을 줄이십시오.'
        : undefined;
  const close = (restoreFocus: boolean): void => {
    if (
      inline &&
      restoreFocus &&
      form.current?.contains(document.activeElement)
    ) {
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
      times[kind] === initialTimes(timer)[kind]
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
    if (!inline) return undefined;
    const controller = new AbortController();
    document.addEventListener(
      'pointerdown',
      event => {
        const target = event.target;
        if (
          target instanceof Element &&
          !form.current?.contains(target) &&
          !isInPopoverOrDialog(target)
        ) {
          outsideSave(false);
        }
      },
      {capture: true, signal: controller.signal},
    );
    return () => controller.abort();
  }, [inline]);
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
  return (
    <form
      ref={form}
      className={inline ? styles.inlineEditor : styles.popoverEditor}
      aria-label={timer ? '타이머 수정' : '타이머 추가'}
      onKeyDown={keyboard}
      onSubmit={event => {
        event.preventDefault();
        save(true);
      }}
    >
      <label className={styles.editorField}>
        {inline ? null : <span>이름</span>}
        <TextField
          block
          size="sm"
          aria-label="이름"
          value={name}
          onChange={setName}
          autoFocus
          onFocus={event => event.currentTarget.select()}
          maxLength={NAME_LIMIT}
          readOnly={locked}
          invalid={nameReason !== undefined}
          invalidReason={nameReason}
        />
      </label>
      {kind === 'clock' ? (
        <span />
      ) : (
        <label className={styles.editorField}>
          {inline ? null : <span>시간</span>}
          <TextField
            block
            size="sm"
            numeric
            aria-label="시간"
            value={times[kind]}
            onChange={value => setTimes({...times, [kind]: value})}
            readOnly={locked}
            placeholder={kind === 'countdownTo' ? 'YYYY-MM-DD HH:mm' : 'mm:ss'}
            invalid={reason !== undefined}
            invalidReason={reason}
            onKeyDown={event => {
              if (
                isComposing(event) ||
                hasModifier(event) ||
                (kind !== 'countdown' && kind !== 'elapsed')
              ) {
                return;
              }
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              event.stopPropagation();
              if (locked || !configuration) return;
              const seconds =
                configuration.kind === 'countdown'
                  ? configuration.duration
                  : configuration.kind === 'elapsed'
                    ? configuration.start
                    : 0;
              const value = seconds + (event.key === 'ArrowUp' ? 1 : -1);
              setTimes({
                ...times,
                [kind]: draftDurationText(
                  Math.min(
                    MAX_TIMER_SECONDS,
                    Math.max(kind === 'elapsed' ? 0 : 1, value),
                  ),
                ),
              });
            }}
          />
        </label>
      )}
      <div className={styles.editorField}>
        {inline ? null : <span>종류</span>}
        <SelectMenu
          size="sm"
          block
          aria-label="타이머 종류"
          disabled={locked}
          value={kind}
          options={timer?.kind === 'clock' ? EXISTING_CLOCK_KINDS : KINDS}
          onChange={setKind}
          {...(inline
            ? {
                valueText: '',
                lead: {kind: 'icon', icon: 'timer'},
                title: (timer?.kind === 'clock'
                  ? EXISTING_CLOCK_KINDS
                  : KINDS
                ).find(option => option.value === kind)?.label,
              }
            : {})}
        />
      </div>
      {inline ? null : (
        <Button
          size="sm"
          variant="primary"
          type="submit"
          disabled={
            locked || nameReason !== undefined || configuration === undefined
          }
          title={nameReason ?? reason}
        >
          추가
        </Button>
      )}
    </form>
  );
}
