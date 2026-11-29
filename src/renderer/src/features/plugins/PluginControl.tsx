import {useState, type JSX, type KeyboardEvent} from 'react';
import {
  MAX_PANEL_TEXT,
  type PluginRow,
  type PluginValue,
} from '@core/schema/plugins/panel';
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {isComposing} from '@renderer/ui/fields/ime';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {TextField} from '@renderer/ui/fields/TextField';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {
  PropertyControl,
  PropertyGroup,
  PropertyRow,
  PropertyValue,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {PluginSwitch} from './PluginSwitch';
import {runPlugin} from './usePlugins';
import styles from './plugins.module.css';

type Field = Extract<
  PluginRow,
  {kind: 'text' | 'secret' | 'number' | 'toggle' | 'choice'}
>;

export function PluginControl({
  panelKey,
  row,
}: {
  readonly panelKey: number;
  readonly row: PluginRow;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const disabled = busy || row.disabled !== undefined;
  const send = (value?: PluginValue): void => {
    if (disabled) return;
    setBusy(true);
    setError(undefined);
    runPlugin({
      kind: 'action',
      key: panelKey,
      action: {id: row.id, ...(value === undefined ? {} : {value})},
    })
      .then(reply => {
        setError(reply.error);
        setBusy(false);
      })
      .catch(() => {
        setBusy(false);
      });
  };
  return (
    <section title={row.disabled}>
      {row.kind === 'heading' ? (
        <PropertyGroup title={row.label}>{null}</PropertyGroup>
      ) : row.kind === 'value' ? (
        <PropertyValue label={row.label} value={row.text} />
      ) : row.kind === 'button' ? (
        <PropertyControl>
          <Button
            size="md"
            disabled={disabled}
            title={row.disabled}
            aria-busy={busy || undefined}
            onClick={() =>
              row.confirm === undefined ? send() : setConfirm(true)
            }
          >
            {row.label}
          </Button>
          {confirm && row.confirm !== undefined ? (
            <AlertDialog
              icon="warning"
              title={row.confirm || row.label}
              initialFocus="cancel"
              onCancel={() => setConfirm(false)}
              actions={[
                {
                  label: '확인',
                  primary: true,
                  disabled,
                  onSelect: () => {
                    setConfirm(false);
                    send();
                  },
                },
              ]}
            />
          ) : null}
        </PropertyControl>
      ) : (
        <PropertyRow label={row.label}>
          {ids => (
            <PluginField row={row} ids={ids} disabled={disabled} send={send} />
          )}
        </PropertyRow>
      )}
      {row.note === undefined ? null : (
        <p className={styles.note}>{row.note}</p>
      )}
      {error === undefined ? null : (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

function PluginField({
  row,
  ids,
  disabled,
  send,
}: {
  readonly row: Field;
  readonly ids: PropertyControlIds;
  readonly disabled: boolean;
  readonly send: (value: PluginValue) => void;
}): JSX.Element {
  const shared = {id: ids.controlId, title: row.disabled};
  switch (row.kind) {
    case 'text':
    case 'secret':
      return (
        <CommitText
          {...shared}
          disabled={disabled}
          send={send}
          secret={row.kind === 'secret'}
          value={row.kind === 'text' ? row.value : ''}
        />
      );
    case 'number':
      return (
        <NumberField
          {...shared}
          value={row.value}
          min={row.min ?? -Number.MAX_VALUE}
          max={row.max ?? Number.MAX_VALUE}
          step={row.step}
          rounding={row.step === undefined ? 'none' : 'step'}
          updateOn="commit"
          disabled={disabled}
          onChange={send}
        />
      );
    case 'toggle':
      return (
        <PluginSwitch
          {...shared}
          checked={row.value}
          disabled={disabled}
          onChange={send}
        />
      );
    case 'choice':
      return (
        <SelectMenu
          {...shared}
          value={row.value}
          options={row.options}
          disabled={disabled}
          aria-labelledby={ids.labelId}
          menuLabel={row.label}
          onChange={send}
          block
        />
      );
  }
}

function CommitText({
  id,
  title,
  value,
  disabled,
  send,
  secret,
}: {
  readonly id: string;
  readonly title: string | undefined;
  readonly value: string;
  readonly disabled: boolean;
  readonly send: (value: string) => void;
  readonly secret: boolean;
}): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft !== null && (secret || draft !== value)) send(draft);
    setDraft(null);
  };
  const enter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || hasModifier(event) || isComposing(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    commit();
  };
  return (
    <TextField
      id={id}
      type={secret ? 'password' : 'text'}
      value={draft ?? value}
      title={title}
      disabled={disabled}
      block
      maxLength={MAX_PANEL_TEXT}
      escapeClears={false}
      autoComplete="off"
      spellCheck={!secret}
      onChange={setDraft}
      onBlur={commit}
      onKeyDown={enter}
    />
  );
}
