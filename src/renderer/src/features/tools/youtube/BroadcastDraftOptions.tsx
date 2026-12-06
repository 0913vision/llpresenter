import {useRef, useState, type JSX} from 'react';
import type {
  BroadcastDetails,
  BroadcastSettings,
} from '@core/schema/youtube/youtube';
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu, type SelectOption} from '@renderer/ui/choices/SelectMenu';
import {Switch} from '@renderer/ui/choices/Switch';
import {
  PropertyControl,
  PropertyGroup,
  type PropertyControlIds,
} from '@renderer/ui/panels/PropertyRow';
import type {DraftFields} from './BroadcastEditDraft';
import styles from './BroadcastEditDraft.module.css';

export interface DraftValues {
  readonly title: string;
  readonly description: string;
  readonly privacy: BroadcastSettings['privacy'];
  readonly category: string;
  readonly thumbnail: string;
  readonly latency: BroadcastDetails['latency'];
  readonly madeForKids: boolean;
  readonly autoStart: boolean;
  readonly autoStop: boolean;
  readonly dvr: boolean;
  readonly recordFromStart: boolean;
  readonly embed: boolean;
  readonly captions: 'disabled' | 'embedded' | 'http';
}

const SWITCHES = [
  ['madeForKids', '아동용 영상'],
  ['autoStart', '자동 시작 사용'],
  ['autoStop', '자동 중단 사용'],
  ['dvr', 'DVR 사용'],
  ['recordFromStart', '시작부터 녹화'],
  ['embed', '퍼가기 허용'],
] as const;

interface LabeledChoices<T extends string> {
  readonly label: string;
  readonly options: ReadonlyArray<SelectOption<T>>;
}

type ChoiceField = 'privacy' | 'category' | 'latency' | 'captions';

function DraftSelect<K extends ChoiceField>({
  fields,
  field,
  ids,
  choices,
}: {
  readonly fields: DraftFields;
  readonly field: K;
  readonly ids: PropertyControlIds;
  readonly choices: LabeledChoices<DraftValues[K]>;
}): JSX.Element {
  const open = useRef(false);
  return (
    <SelectMenu
      id={ids.controlId}
      aria-labelledby={ids.labelId}
      menuLabel={choices.label}
      options={choices.options}
      value={fields.values[field]}
      disabled={fields.disabled}
      block
      onChange={value => fields.change(field, value)}
      onOpen={() => {
        open.current = true;
      }}
      onClose={() => {
        open.current = false;
      }}
      onBlur={() => {
        if (!open.current) fields.finish(field);
      }}
    />
  );
}

function choiceRow<K extends ChoiceField>(
  fields: DraftFields,
  field: K,
  choices: LabeledChoices<DraftValues[K]>,
): JSX.Element {
  return fields.row(field, choices.label, ids => (
    <DraftSelect fields={fields} field={field} ids={ids} choices={choices} />
  ));
}

export function BroadcastDraftOptions({
  fields,
}: {
  readonly fields: DraftFields;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const thumbnailInput = useRef<HTMLInputElement>(null);
  const {values, disabled, row, change, finish} = fields;
  return (
    <>
      {choiceRow(fields, 'privacy', {
        label: '공개 범위',
        options: [
          {value: 'public', label: '공개'},
          {value: 'unlisted', label: '일부 공개'},
          {value: 'private', label: '비공개'},
        ],
      })}
      <PropertyControl>
        <Button
          size="md"
          aria-expanded={open}
          icon={open ? 'up' : 'down'}
          onClick={() => setOpen(!open)}
        >
          옵션
        </Button>
      </PropertyControl>
      {open ? (
        <PropertyGroup title="방송 옵션">
          {choiceRow(fields, 'category', {
            label: '카테고리',
            options: [
              {value: '22', label: '인물/블로그'},
              {value: '10', label: '음악'},
              {value: '27', label: '교육'},
            ],
          })}
          {row('thumbnail', '미리보기', ({controlId}) => (
            <span className={styles.thumbnail}>
              <input
                ref={thumbnailInput}
                type="file"
                hidden
                accept="image/png,image/jpeg"
                disabled={disabled}
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  if (file) change('thumbnail', file.name);
                  event.currentTarget.value = '';
                }}
              />
              <span>{values.thumbnail || '없음'}</span>
              <Button
                id={controlId}
                size="md"
                disabled={disabled}
                onClick={() => thumbnailInput.current?.click()}
                onBlur={() => finish('thumbnail')}
              >
                이미지 선택
              </Button>
            </span>
          ))}
          {choiceRow(fields, 'latency', {
            label: '지연 시간',
            options: [
              {value: 'normal', label: '기본'},
              {value: 'low', label: '짧음'},
              {value: 'ultraLow', label: '매우 짧음'},
            ],
          })}
          {choiceRow(fields, 'captions', {
            label: '자막',
            options: [
              {value: 'disabled', label: '사용 안 함'},
              {value: 'embedded', label: '영상에 포함'},
              {value: 'http', label: 'HTTP 전송'},
            ],
          })}
          {SWITCHES.map(([key, label]) =>
            row(key, label, ({controlId}) => (
              <Switch
                id={controlId}
                checked={values[key]}
                disabled={disabled}
                onChange={checked => change(key, checked)}
                onBlur={() => finish(key)}
              />
            )),
          )}
        </PropertyGroup>
      ) : null}
    </>
  );
}
