import {useId, useLayoutEffect, useRef, useState, type JSX} from 'react';
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {Menu} from '@renderer/ui/menus/Menu';
import type {MenuItem} from '@renderer/ui/menus/menuModel';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './YoutubeTemplateField.module.css';

interface TemplateFieldProps {
  readonly label: string;
  readonly value: string;
  readonly preview: string;
  readonly onChange: (value: string) => void;
  readonly limit: number;
  readonly disabled: boolean;
  readonly variables: readonly string[];
  readonly multiline?: boolean;
  readonly placement?: 'preferences' | 'tools' | undefined;
}

export function TemplateField({
  label,
  value,
  preview,
  onChange,
  limit,
  disabled,
  variables,
  multiline = false,
  placement = 'tools',
}: TemplateFieldProps): JSX.Element {
  const preferencesId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [insertion, setInsertion] = useState<{
    readonly field: HTMLInputElement | HTMLTextAreaElement;
    readonly caret: number;
  }>();

  useLayoutEffect(() => {
    if (insertion?.field.isConnected) {
      insertion.field.focus();
      insertion.field.setSelectionRange(insertion.caret, insertion.caret);
    }
  }, [insertion]);

  function insert(variable: string): void {
    const field = multiline ? area.current : input.current;
    if (disabled || !field) return;
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? start;
    const next = value.slice(0, start) + variable + value.slice(end);
    if (next.length > limit) return;
    onChange(next);
    setInsertion({field, caret: start + variable.length});
  }

  function editor(controlId: string): JSX.Element {
    const props = {id: controlId, value, onChange, maxLength: limit, disabled};
    return multiline ? (
      <TextArea
        {...props}
        ref={area}
        rows={placement === 'tools' ? 2 : undefined}
        className={placement === 'tools' ? styles.compactText : undefined}
      />
    ) : (
      <TextField
        {...props}
        ref={input}
        size={placement === 'tools' ? 'sm' : 'md'}
        block
      />
    );
  }

  function previewOutput(
    controlId: string,
    className: string | undefined,
  ): JSX.Element {
    return (
      <output
        aria-label={`${label} 미리보기`}
        htmlFor={controlId}
        className={className}
      >
        {preview}
      </output>
    );
  }

  const menuLabel = `${label} 변수 삽입`;
  if (placement === 'preferences') {
    return (
      <div className={styles.preferencesField}>
        <label htmlFor={preferencesId} className={styles.label}>
          {label}
        </label>
        <Button
          className={styles.variable}
          size="md"
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={anchor !== undefined}
          disabled={disabled}
          onClick={event => setAnchor(event.currentTarget)}
        >
          변수 삽입
        </Button>
        <div className={styles.editor}>{editor(preferencesId)}</div>
        <div className={styles.preview}>
          <span className={styles.label}>미리보기</span>
          {previewOutput(preferencesId, styles.previewBox)}
        </div>
        {anchor ? (
          <Menu
            label={menuLabel}
            anchor={{kind: 'element', element: anchor}}
            onClose={() => setAnchor(undefined)}
            entries={[
              {
                kind: 'group',
                id: 'template-variable-help',
                label: '템플릿 변수',
              },
              ...variables.map((variable): MenuItem => ({
                kind: 'item',
                id: variable,
                label: variable,
                onSelect: () => insert(variable),
              })),
            ]}
          />
        ) : null}
      </div>
    );
  }

  return (
    <PropertyRow label={label} alignTop>
      {({controlId}) => (
        <div className={styles.templateField}>
          {editor(controlId)}
          {previewOutput(controlId, styles.filled)}
          <SelectMenu
            size="sm"
            aria-label={menuLabel}
            valueText="변수 삽입"
            value={undefined}
            options={variables.map(value => ({value, label: value}))}
            disabled={disabled}
            onChange={insert}
          />
        </div>
      )}
    </PropertyRow>
  );
}
