import {useEffect, useState, type JSX, type ReactNode} from 'react';
import {shallow} from 'zustand/shallow';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {Button} from '@renderer/ui/buttons/Button';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  PropertyControl,
  PropertyRow,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import {broadcastMetadataReason} from './broadcastMetadata';
import {BroadcastDraftOptions, type DraftValues} from './BroadcastDraftOptions';
import styles from './BroadcastEditDraft.module.css';

export type BroadcastDraftMode = 'a' | 'b';
const CONFIRMATION_MS = 2500;

interface FieldResult {
  readonly reason?: string | undefined;
}

export interface DraftFields {
  readonly values: DraftValues;
  readonly disabled: boolean;
  readonly change: <K extends keyof DraftValues>(
    key: K,
    value: DraftValues[K],
  ) => void;
  readonly finish: (key: keyof DraftValues) => void;
  readonly row: (
    key: keyof DraftValues,
    label: string,
    control: (ids: PropertyControlIds) => ReactNode,
  ) => JSX.Element;
}

function initialValues(state: YoutubeState): DraftValues {
  return {
    title: state.title ?? '',
    description: state.description ?? '',
    privacy: state.privacy ?? 'unlisted',
    category: state.details?.category ?? '22',
    thumbnail: state.thumbnailName ?? '',
    latency: state.details?.latency ?? 'normal',
    madeForKids: state.details?.madeForKids ?? false,
    autoStart: state.details?.autoStart ?? false,
    autoStop: state.details?.autoStop ?? false,
    dvr: state.details?.dvr ?? true,
    recordFromStart: true,
    embed: true,
    captions: 'disabled',
  };
}

export function BroadcastEditDraft({
  mode,
  state,
  disabled,
  onTitleSaved,
}: {
  readonly mode: BroadcastDraftMode;
  readonly state: YoutubeState;
  readonly disabled: boolean;
  readonly onTitleSaved: (title: string) => void;
}): JSX.Element {
  const [saved, setSaved] = useState(() => initialValues(state));
  const [values, setValues] = useState(saved);
  const [results, setResults] = useState<
    Partial<Record<keyof DraftValues, FieldResult>>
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

  function change<K extends keyof DraftValues>(
    key: K,
    value: DraftValues[K],
  ): void {
    setConfirmation(undefined);
    setResults(previous => ({...previous, [key]: undefined}));
    setValues(previous => ({...previous, [key]: value}));
  }

  function finish(key: keyof DraftValues): void {
    if (mode !== 'b' || disabled || values[key] === saved[key]) return;
    const reason =
      key === 'title' ? broadcastMetadataReason(values.title, '') : undefined;
    setResults(previous => ({...previous, [key]: {reason}}));
    if (reason) return;
    const value = key === 'title' ? values.title.trim() : values[key];
    setSaved(previous => ({...previous, [key]: value}));
    setValues(previous => ({...previous, [key]: value}));
    if (key === 'title') onTitleSaved(values.title.trim());
  }

  function save(): void {
    const reason = broadcastMetadataReason(values.title, values.description);
    setConfirmation({reason});
    if (reason) return;
    const normalized = {...values, title: values.title.trim()};
    setSaved(normalized);
    setValues(normalized);
    onTitleSaved(normalized.title);
  }

  function row(
    key: keyof DraftValues,
    label: string,
    control: (ids: PropertyControlIds) => ReactNode,
  ): JSX.Element {
    const fieldDirty = values[key] !== saved[key];
    const result = results[key];
    return (
      <PropertyRow key={key} label={label} alignTop={key === 'description'}>
        {ids => (
          <span className={styles.field}>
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

  const fields = {values, disabled, change, finish, row};

  return (
    <>
      {row('title', '방송 제목', ({controlId}) => (
        <TextField
          id={controlId}
          value={values.title}
          maxLength={100}
          block
          disabled={disabled}
          onChange={value => change('title', value)}
          onBlur={() => finish('title')}
        />
      ))}
      {row('description', '방송 설명', ({controlId}) => (
        <TextArea
          id={controlId}
          rows={2}
          value={values.description}
          maxLength={5000}
          disabled={disabled}
          onChange={value => change('description', value)}
          onBlur={() => finish('description')}
        />
      ))}
      <BroadcastDraftOptions fields={fields} />
      {mode === 'a' ? (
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
              size="md"
              disabled={disabled || !dirty}
              onClick={() => {
                setValues(saved);
                setConfirmation(undefined);
              }}
            >
              되돌리기
            </Button>
            <Button
              size="md"
              variant="primary"
              disabled={disabled || !dirty}
              onClick={save}
            >
              저장
            </Button>
          </span>
        </PropertyControl>
      ) : null}
    </>
  );
}
