import {useEffect, useState, type JSX, type ReactNode} from 'react';
import {shallow} from 'zustand/shallow';
import {Button} from '@renderer/ui/buttons/Button';
import {
  PropertyControl,
  PropertyRow,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import type {ControlSize} from '@renderer/ui/types';
import {classNames} from '@renderer/ui/classNames';
import type {YoutubeDraftMode} from './youtubeDraftMode';
import styles from './YoutubeDraftForm.module.css';
import pageStyles from './YoutubePage.module.css';

const CONFIRMATION_MS = 2500;

interface FieldResult {
  readonly reason?: string | undefined;
}

interface DraftFields<Values> {
  readonly values: Values;
  readonly disabled: boolean;
  readonly change: <K extends keyof Values>(key: K, value: Values[K]) => void;
  readonly finish: <K extends keyof Values>(key: K, value?: Values[K]) => void;
  readonly row: (
    key: keyof Values & string,
    row: {readonly label: string; readonly alignTop?: boolean | undefined},
    control: (ids: PropertyControlIds) => ReactNode,
  ) => JSX.Element;
}

type CommitResult<Values> =
  {readonly values: Values} | {readonly reason: string};

interface DraftFormProps<Values extends object> {
  readonly mode: YoutubeDraftMode;
  readonly initialValues: Values;
  readonly disabled: boolean;
  readonly size: ControlSize;
  readonly commit: (values: Values, saved: Values) => CommitResult<Values>;
  readonly children: (fields: DraftFields<Values>) => ReactNode;
}

export function YoutubeDraftForm<Values extends object>({
  mode,
  initialValues,
  disabled,
  size,
  commit,
  children,
}: DraftFormProps<Values>): JSX.Element {
  const [saved, setSaved] = useState(initialValues);
  const [values, setValues] = useState(saved);
  const [results, setResults] = useState<
    Partial<Record<keyof Values, FieldResult>>
  >({});
  const [confirmation, setConfirmation] = useState<FieldResult>();
  const dirty = !shallow(values, saved);

  useEffect(() => {
    if (!confirmation || confirmation.reason) return undefined;
    const timeout = window.setTimeout(
      () => setConfirmation(undefined),
      CONFIRMATION_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [confirmation]);

  function change<K extends keyof Values>(key: K, value: Values[K]): void {
    setConfirmation(undefined);
    setResults(previous => ({...previous, [key]: undefined}));
    setValues(previous => ({...previous, [key]: value}));
  }

  function finish<K extends keyof Values>(key: K, value = values[key]): void {
    if (mode !== 'b' || disabled || value === saved[key]) return;
    const next = {...saved};
    next[key] = value;
    const result = commit(next, saved);
    if ('reason' in result) {
      setResults(previous => ({...previous, [key]: {reason: result.reason}}));
      return;
    }
    setResults(previous => ({...previous, [key]: {}}));
    setSaved(result.values);
    setValues(previous => ({...previous, [key]: result.values[key]}));
  }

  function save(): void {
    const result = commit(values, saved);
    if ('reason' in result) {
      setConfirmation({reason: result.reason});
      return;
    }
    setSaved(result.values);
    setValues(result.values);
    setConfirmation({});
  }

  function row(
    key: keyof Values & string,
    {
      label,
      alignTop = false,
    }: {readonly label: string; readonly alignTop?: boolean | undefined},
    control: (ids: PropertyControlIds) => ReactNode,
  ): JSX.Element {
    const fieldDirty = values[key] !== saved[key];
    const result = results[key];
    return (
      <PropertyRow key={key} label={label} alignTop={alignTop}>
        {ids => (
          <span className={styles.field} data-size={size}>
            {control(ids)}
            {result?.reason ? (
              <span className={styles.failure} role="alert">
                {result.reason}
              </span>
            ) : (
              <span
                className={styles.mark}
                role="status"
                data-changed={fieldDirty}
              >
                {fieldDirty ? '변경됨' : result ? '저장됨' : ''}
              </span>
            )}
          </span>
        )}
      </PropertyRow>
    );
  }

  return (
    <>
      {children({values, disabled, change, finish, row})}
      {mode === 'a' ? (
        <div
          className={classNames(
            styles.actions,
            size === 'md' && pageStyles.standalone,
          )}
          data-size={size}
        >
          <PropertyControl>
            <span className={styles.footer}>
              {confirmation?.reason ? (
                <span className={styles.failure} role="alert">
                  {confirmation.reason}
                </span>
              ) : (
                <span className={styles.mark} role="status">
                  {confirmation ? '저장했습니다.' : ''}
                </span>
              )}
              <Button
                size={size}
                disabled={disabled || !dirty}
                onClick={() => {
                  setValues(saved);
                  setConfirmation(undefined);
                }}
              >
                되돌리기
              </Button>
              <Button
                size={size}
                variant="primary"
                disabled={disabled || !dirty}
                onClick={save}
              >
                저장
              </Button>
            </span>
          </PropertyControl>
        </div>
      ) : null}
    </>
  );
}
