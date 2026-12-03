import {useEffect, useRef, useState, type JSX} from 'react';
import {useRenameDraft} from '@renderer/ui/fields/useRenameDraft';
import type {Label} from '@core/schema/services/labels';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import type {AppliedRename, LabelCatalog} from './labelCatalog';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {LONG_NAME_REASON} from '@renderer/ui/fields/nameReason';

/** Why a blank label name can't be saved. */
export const EMPTY_LABEL_NAME_REASON = '이름표 이름을 입력하십시오.';
/** Why a label name that another label has can't be saved. */
export const DUPLICATE_LABEL_NAME_REASON =
  '같은 이름의 이름표가 있습니다. 다른 이름을 입력하십시오.';

/** The labels file stores unique, nonblank names without trimming old names. */
export function labelNameReason(
  name: string,
  labels: readonly Label[],
): string | undefined {
  if (name.trim() === '') return EMPTY_LABEL_NAME_REASON;
  if (name.trim().length > SLIDE_LIMITS.label) return LONG_NAME_REASON;
  if (labels.some(label => label.name === name.trim())) {
    return DUPLICATE_LABEL_NAME_REASON;
  }
  return undefined;
}

interface LabelNameFieldProps {
  readonly label: Label;
  readonly labels: readonly Label[];
  readonly store: LabelCatalog;
  readonly locked: boolean;
  readonly onRename: (from: string, to: string) => void;
  readonly onDraft: (save: (() => Promise<boolean>) | null) => void;
}

function NameDraft({
  label,
  labels,
  store,
  locked,
  onRename,
  onDraft,
  onClose,
  autoFocus,
}: LabelNameFieldProps & {
  readonly onClose: () => void;
  readonly autoFocus: boolean;
}): JSX.Element {
  const [applied, setApplied] = useState<AppliedRename | null>(null);
  // NOTE(0913vision): A name that was accepted stays here, so settling again
  // before the next draft starts says the same.
  const pendingSave = useRef<Promise<boolean> | null>(null);
  const currentName = applied?.name ?? label.name;
  const draft = useRenameDraft(
    label.name,
    {
      maxLength: SLIDE_LIMITS.label,
      validate: name =>
        labelNameReason(
          name,
          labels.filter(item => item.name !== currentName),
        ),
      onCommit: name => {
        const retry = applied !== null && name === applied.name;
        if (!retry) onRename(currentName, name);
        const saved = retry
          ? store.retryRename(applied)
          : store.renameLabel(currentName, name, setApplied);
        const pending = saved.then(
          accepted => {
            if (!accepted) pendingSave.current = null;
            return accepted;
          },
          (error: unknown) => {
            pendingSave.current = null;
            throw error;
          },
        );
        pendingSave.current = pending;
        return pending;
      },
      onClose,
    },
    locked,
  );
  const {changed, save: saveDraft} = draft;
  useEffect(() => {
    const save = changed ? () => pendingSave.current ?? saveDraft() : null;
    onDraft(save);
    return () => onDraft(null);
  }, [onDraft, changed, saveDraft]);
  return (
    <TextField
      aria-label={`${label.name} 이름`}
      {...draft.field}
      onKeyDown={event => {
        if (isComposing(event)) return;
        if (event.key === 'Escape' && !draft.changed && !hasModifier(event)) {
          return;
        }
        if (
          event.key === 'Tab' &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey
        ) {
          draft.commit();
        }
        draft.field.onKeyDown(event);
      }}
      autoFocus={autoFocus}
      block
      onBlur={event => {
        if (
          !draft.valid &&
          event.currentTarget.closest('[data-label-manager]')
        ) {
          return;
        }
        if (
          event.relatedTarget instanceof Element &&
          event.relatedTarget.closest('button') &&
          event.currentTarget
            .closest('[data-label-manager]')
            ?.contains(event.relatedTarget)
        ) {
          return;
        }
        draft.field.onBlur(event);
      }}
    />
  );
}

/** Keeps each inline rename recoverable and starts a new draft after acceptance. */
export function LabelNameField(props: LabelNameFieldProps): JSX.Element {
  const [session, setSession] = useState({generation: 0, autoFocus: false});
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div ref={frame}>
      <NameDraft
        key={session.generation}
        {...props}
        autoFocus={session.autoFocus}
        onClose={() => {
          const autoFocus =
            frame.current?.contains(document.activeElement) ?? false;
          setSession(current => ({
            generation: current.generation + 1,
            autoFocus,
          }));
        }}
      />
    </div>
  );
}
