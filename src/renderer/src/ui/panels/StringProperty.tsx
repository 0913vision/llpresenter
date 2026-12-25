import {useContext, useState, type JSX, type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';
import {PropertyHistory} from '../fields/propertyHistory';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';

/**
 * Buffers a string until blur or Enter; Escape and invalid values keep the
 * saved value. The field stops at `maxLength`, which every use names, so no
 * value reaches main longer than its file takes.
 */
export function StringProperty({
  label,
  value,
  maxLength,
  reason,
  commit,
  validate = () => undefined,
  autoFocus = false,
  placeholder,
  onCancel,
  returnFocus: focus,
  prefix,
  onResolved,
}: {
  label: string;
  value: string;
  maxLength: number;
  reason: string | undefined;
  commit: (value: string) => void;
  validate?: (value: string) => string | undefined;
  autoFocus?: boolean;
  placeholder?: string | undefined;
  onCancel?: () => void;
  /** Commits in place on Enter and returns focus here on Escape. */
  returnFocus?: (() => void) | undefined;
  prefix?: ReactNode;
  onResolved?: (value: string) => void;
}): JSX.Element {
  const history = useContext(PropertyHistory);
  const returnFocus = focus ?? history?.focus;
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const problem = validate(shown);
  const resolve = (): void => {
    if (reason === undefined && problem === undefined && shown !== value) {
      commit(shown);
    }
    onResolved?.(problem === undefined ? shown : value);
    setDraft(null);
  };
  return (
    <PropertyRow label={label}>
      {({controlId}) => (
        <>
          {prefix}
          <TextField
            data-property-field={history !== null ? '' : undefined}
            data-property-draft={
              history !== null && draft !== null ? '' : undefined
            }
            id={controlId}
            block
            autoFocus={autoFocus}
            placeholder={placeholder}
            maxLength={maxLength}
            value={shown}
            readOnly={reason !== undefined}
            title={reason}
            invalid={problem !== undefined}
            invalidReason={problem}
            onChange={setDraft}
            onBlur={() => {
              resolve();
              onCancel?.();
            }}
            onKeyDown={event => {
              if (isComposing(event)) return;
              if (returnFocus !== undefined && hasModifier(event)) return;
              if (event.key === 'Enter') {
                if (returnFocus === undefined) event.currentTarget.blur();
                else {
                  event.preventDefault();
                  resolve();
                }
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                if (history !== null && draft !== null) {
                  event.stopPropagation();
                  setDraft(null);
                } else if (returnFocus === undefined) {
                  setDraft(null);
                  onCancel?.();
                } else {
                  flushSync(() => setDraft(null));
                  returnFocus();
                }
              }
            }}
          />
        </>
      )}
    </PropertyRow>
  );
}
