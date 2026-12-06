import {useLayoutEffect, useRef, useState, type JSX} from 'react';
import {TEMPLATE_VARIABLES} from '@core/youtube';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './YoutubeTab.module.css';

const VARIABLES = TEMPLATE_VARIABLES.map(value => ({value, label: value}));

interface TemplateFieldProps {
  readonly label: string;
  readonly value: string;
  readonly preview: string;
  readonly onChange: (value: string) => void;
  readonly limit: number;
  readonly disabled: boolean;
  readonly multiline?: boolean;
}

export function TemplateField({
  label,
  value,
  preview,
  onChange,
  limit,
  disabled,
  multiline = false,
}: TemplateFieldProps): JSX.Element {
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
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
    if (!field) return;
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? start;
    const next = value.slice(0, start) + variable + value.slice(end);
    if (next.length > limit) return;
    onChange(next);
    setInsertion({field, caret: start + variable.length});
  }

  return (
    <PropertyRow label={label} alignTop>
      {({controlId}) => {
        const props = {
          id: controlId,
          value,
          onChange,
          maxLength: limit,
          disabled,
        };
        return (
          <div className={styles.templateField}>
            {multiline ? (
              <TextArea
                {...props}
                ref={area}
                rows={2}
                className={styles.compactText}
              />
            ) : (
              <TextField {...props} ref={input} size="sm" block />
            )}
            <output
              aria-label={`${label} 미리보기`}
              htmlFor={controlId}
              className={styles.filled}
            >
              {preview}
            </output>
            <SelectMenu
              size="sm"
              aria-label={`${label} 변수 삽입`}
              valueText="변수 삽입"
              value={undefined}
              options={VARIABLES}
              disabled={disabled}
              onChange={insert}
            />
          </div>
        );
      }}
    </PropertyRow>
  );
}
