import {useId, type JSX} from 'react';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {TextArea, type TextAreaProps} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './YoutubeTemplateField.module.css';

interface TemplateFieldProps {
  readonly label: string;
  readonly value: string;
  readonly preview: string;
  readonly onChange: (value: string) => void;
  readonly limit: number;
  readonly disabled: boolean;
  readonly multiline?: boolean;
  readonly resize?: TextAreaProps['resize'];
  readonly placement?: 'preferences' | 'tools' | undefined;
}

export function TemplateField({
  label,
  value,
  preview,
  onChange,
  limit,
  disabled,
  multiline = false,
  resize,
  placement = 'tools',
}: TemplateFieldProps): JSX.Element {
  const preferencesId = useId();
  function editor(controlId: string): JSX.Element {
    const props = {id: controlId, value, onChange, maxLength: limit, disabled};
    return multiline ? (
      <TextArea
        {...props}
        rows={placement === 'tools' && resize === undefined ? 2 : undefined}
        resize={placement === 'tools' ? resize : undefined}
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
    <IconButton
      icon="info"
      label={`${label} 템플릿 도움말`}
      title="방송 템플릿 도움말"
      size={placement === 'preferences' ? 'md' : 'sm'}
      className={placement === 'preferences' ? styles.variable : undefined}
      onClick={() => window.llp?.youtube.openTemplateHelp()}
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
