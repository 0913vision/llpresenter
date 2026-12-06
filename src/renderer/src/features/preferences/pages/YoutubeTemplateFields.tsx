import type {JSX} from 'react';
import {
  YOUTUBE_DESCRIPTION_TEMPLATE_MAX,
  YOUTUBE_SHARE_TEMPLATE_MAX,
  YOUTUBE_TITLE_TEMPLATE_MAX,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import {
  fillTemplate,
  templateVariables,
  type WorshipSnapshot,
} from '@core/youtube';
import {TemplateField} from './YoutubeTemplateField';

export interface TemplateFieldsProps {
  readonly template: YoutubeTemplate;
  readonly snapshot: WorshipSnapshot;
  readonly disabled: boolean;
  readonly onChange: (change: Partial<YoutubeTemplate>) => void;
}

export const templateFields = [
  {
    key: 'title',
    label: '방송 제목',
    limit: YOUTUBE_TITLE_TEMPLATE_MAX,
    multiline: false,
  },
  {
    key: 'description',
    label: '방송 설명',
    limit: YOUTUBE_DESCRIPTION_TEMPLATE_MAX,
    multiline: true,
  },
  {
    key: 'kakaoMessage',
    label: '카톡 문구',
    limit: YOUTUBE_SHARE_TEMPLATE_MAX,
    multiline: true,
  },
] as const;

export function YoutubeTemplateFields({
  template,
  snapshot,
  disabled,
  onChange,
}: TemplateFieldsProps): JSX.Element {
  const variables = templateVariables(snapshot.sections);
  return (
    <>
      {templateFields.map(({key, label, limit, multiline}) => {
        const value = template[key] ?? '';
        const filled = fillTemplate(value, snapshot);
        return (
          <TemplateField
            key={key}
            label={label}
            value={value}
            preview={key === 'title' ? filled.trim() : filled}
            onChange={next => onChange({[key]: next})}
            limit={limit}
            disabled={disabled}
            variables={variables}
            multiline={multiline}
          />
        );
      })}
    </>
  );
}
