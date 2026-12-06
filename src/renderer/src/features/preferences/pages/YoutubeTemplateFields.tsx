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

interface TemplateFieldsProps {
  readonly template: YoutubeTemplate;
  readonly snapshot: WorshipSnapshot;
  readonly disabled: boolean;
  readonly placement?: 'preferences' | 'tools' | undefined;
  readonly onChange: (change: Partial<YoutubeTemplate>) => void;
}

export function YoutubeTemplateFields({
  template,
  snapshot,
  disabled,
  placement,
  onChange,
}: TemplateFieldsProps): JSX.Element {
  const variables = templateVariables(snapshot.sections);
  const kakaoMessage = template.kakaoMessage ?? '';
  return (
    <>
      <TemplateField
        placement={placement}
        label="방송 제목"
        value={template.title}
        preview={fillTemplate(template.title, snapshot).trim()}
        onChange={title => onChange({title})}
        limit={YOUTUBE_TITLE_TEMPLATE_MAX}
        disabled={disabled}
        variables={variables}
      />
      <TemplateField
        placement={placement}
        label="방송 설명"
        value={template.description}
        preview={fillTemplate(template.description, snapshot)}
        onChange={description => onChange({description})}
        limit={YOUTUBE_DESCRIPTION_TEMPLATE_MAX}
        disabled={disabled}
        variables={variables}
        multiline
      />
      <TemplateField
        placement={placement}
        label="카톡 문구"
        value={kakaoMessage}
        preview={fillTemplate(kakaoMessage, snapshot)}
        onChange={kakaoMessage => onChange({kakaoMessage})}
        limit={YOUTUBE_SHARE_TEMPLATE_MAX}
        disabled={disabled}
        variables={variables}
        multiline
      />
    </>
  );
}
