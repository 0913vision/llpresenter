import {useId, type JSX} from 'react';
import type {WorshipSnapshot} from '@core/youtube';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {YoutubeVariableHelp} from './YoutubeVariableHelp';
import styles from './YoutubeTemplateField.module.css';

interface TemplateFieldProps {
  readonly label: string;
  readonly value: string;
  readonly preview: string;
  readonly onChange: (value: string) => void;
  readonly limit: number;
  readonly disabled: boolean;
  readonly snapshot: WorshipSnapshot;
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
  snapshot,
  multiline = false,
  placement = 'tools',
}: TemplateFieldProps): JSX.Element {
  const preferencesId = useId();
  function editor(controlId: string): JSX.Element {
    const props = {id: controlId, value, onChange, maxLength: limit, disabled};
    return multiline ? (
      <TextArea
        {...props}
        rows={placement === 'tools' ? 2 : undefined}
        className={placement === 'tools' ? styles.compactText : undefined}
      />
    ) : (
      <TextField {...props} size={placement === 'tools' ? 'sm' : 'md'} block />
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

  const help = (
    <YoutubeVariableHelp
      fieldLabel={label}
      snapshot={snapshot}
      size={placement === 'preferences' ? 'md' : 'sm'}
      className={placement === 'preferences' ? styles.variable : undefined}
    />
  );
  if (placement === 'preferences') {
    return (
      <div className={styles.preferencesField}>
        <label htmlFor={preferencesId} className={styles.label}>
          {label}
        </label>
        {help}
        <div className={styles.editor}>{editor(preferencesId)}</div>
        <div className={styles.preview}>
          <span className={styles.label}>미리보기</span>
          {previewOutput(preferencesId, styles.previewBox)}
        </div>
      </div>
    );
  }

  return (
    <PropertyRow label={label} alignTop>
      {({controlId}) => (
        <div className={styles.templateField}>
          {editor(controlId)}
          {help}
          {previewOutput(controlId, styles.filled)}
        </div>
      )}
    </PropertyRow>
  );
}
