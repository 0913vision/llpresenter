import {useId, useLayoutEffect, useRef, useState, type JSX} from 'react';
import {
  fillShareTemplate,
  fillTemplate,
  templateVariables,
} from '@core/youtube';
import {Button} from '@renderer/ui/buttons/Button';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {Menu} from '@renderer/ui/menus/Menu';
import type {YoutubeDraftMode} from './youtubeDraftMode';
import {
  templateFields,
  type TemplateFieldsProps,
} from './YoutubeTemplateFields';
import styles from './YoutubeTemplateDraft.module.css';

type TemplateField = (typeof templateFields)[number];
type Editor = HTMLInputElement | HTMLTextAreaElement;

interface VariableMenu {
  readonly anchor: HTMLButtonElement;
  readonly field: TemplateField;
}

export function YoutubeTemplateDraft({
  mode,
  template,
  snapshot,
  broadcastLink,
  disabled,
  onChange,
}: TemplateFieldsProps & {
  readonly mode: YoutubeDraftMode;
  readonly broadcastLink: string | undefined;
}): JSX.Element {
  const id = useId();
  const editors = useRef<Partial<Record<TemplateField['key'], Editor | null>>>(
    {},
  );
  const [focused, setFocused] = useState<TemplateField>();
  const [menu, setMenu] = useState<VariableMenu>();
  const [insertion, setInsertion] = useState<{
    readonly editor: Editor;
    readonly caret: number;
  }>();

  useLayoutEffect(() => {
    if (!insertion?.editor.isConnected) return;
    insertion.editor.focus();
    insertion.editor.setSelectionRange(insertion.caret, insertion.caret);
  }, [insertion]);

  function insert(field: TemplateField, variable: string): void {
    const editor = editors.current[field.key];
    if (disabled || !editor) return;
    const {value} = editor;
    const start = editor.selectionStart ?? value.length;
    const end = editor.selectionEnd ?? start;
    const next = value.slice(0, start) + variable + value.slice(end);
    if (next.length > field.limit) return;
    onChange({[field.key]: next});
    setInsertion({editor, caret: start + variable.length});
  }

  function variableButton(field: TemplateField | undefined): JSX.Element {
    const label =
      mode === 'a' && field ? `${field.label} 변수 삽입` : '변수 삽입';
    return (
      <Button
        size="md"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={field !== undefined && menu?.field === field}
        disabled={disabled || !field}
        title={
          !disabled && !field ? '변수를 넣을 필드를 선택하십시오.' : undefined
        }
        onClick={event => {
          if (field) setMenu({anchor: event.currentTarget, field});
        }}
      >
        변수 삽입
      </Button>
    );
  }

  function preview(field: TemplateField, label: string): JSX.Element {
    const value = template[field.key] ?? '';
    const filled =
      field.key === 'kakaoMessage'
        ? fillShareTemplate(value, {
            ...snapshot,
            broadcastLink: broadcastLink ?? '',
          })
        : fillTemplate(value, snapshot);
    const labelId = `${id}-${field.key}-preview`;
    return (
      <div key={field.key} className={styles.preview}>
        <span id={labelId} className={styles.label}>
          {label}
        </span>
        <output
          aria-label={mode === 'a' ? `${field.label} 미리보기` : undefined}
          aria-labelledby={mode === 'b' ? labelId : undefined}
          htmlFor={`${id}-${field.key}`}
          className={styles.result}
        >
          {field.key === 'title' ? filled.trim() : filled}
        </output>
      </div>
    );
  }

  return (
    <div className={mode === 'a' ? styles.stacked : styles.columns}>
      <div className={styles.fields}>
        {mode === 'b' ? (
          <div className={styles.toolbar}>{variableButton(focused)}</div>
        ) : null}
        {templateFields.map(field => {
          const controlId = `${id}-${field.key}`;
          const props = {
            id: controlId,
            ref: (editor: Editor | null) => {
              editors.current[field.key] = editor;
            },
            value: template[field.key] ?? '',
            maxLength: field.limit,
            disabled,
            onFocus: () => setFocused(field),
            onChange: (next: string) => onChange({[field.key]: next}),
          };
          return (
            <div key={field.key} className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor={controlId} className={styles.label}>
                  {field.label}
                </label>
                {mode === 'a' ? variableButton(field) : null}
              </div>
              {field.multiline ? (
                <TextArea {...props} />
              ) : (
                <TextField {...props} size="md" block />
              )}
              {mode === 'a' ? preview(field, '미리보기') : null}
            </div>
          );
        })}
      </div>
      {mode === 'b' ? (
        <section aria-labelledby={`${id}-preview`} className={styles.panel}>
          <h3 id={`${id}-preview`} className={styles.heading}>
            미리보기
          </h3>
          {templateFields.map(field => preview(field, field.label))}
        </section>
      ) : null}
      {menu ? (
        <Menu
          label={menu.anchor.getAttribute('aria-label') ?? '변수 삽입'}
          anchor={{kind: 'element', element: menu.anchor}}
          onClose={() => setMenu(undefined)}
          entries={templateVariables(snapshot.sections).map(variable => ({
            kind: 'item',
            id: variable,
            label: variable,
            onSelect: () => insert(menu.field, variable),
          }))}
        />
      ) : null}
    </div>
  );
}
