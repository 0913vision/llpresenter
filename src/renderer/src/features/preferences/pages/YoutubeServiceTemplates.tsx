import {useState, type JSX} from 'react';
import type {ServiceDocument} from '@core/schema/services/contentDocuments';
import {
  EMPTY_YOUTUBE_TEMPLATE,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import {logFailure} from '@renderer/platform/logFailure';
import {useThemes} from '@renderer/platform/documents/themes';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyControl, PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {saveBroadcastTemplate} from './saveBroadcastTemplate';
import {OpenYoutubeService} from './OpenYoutubeService';
import {worshipSnapshot} from './worshipSnapshot';
import {YoutubeTemplateFields} from './YoutubeTemplateFields';
import styles from './YoutubePage.module.css';

export function YoutubeServiceTemplates(): JSX.Element {
  return (
    <OpenYoutubeService>
      {document =>
        document === null ? null : (
          <TemplateEditor key={document.service.id} document={document} />
        )
      }
    </OpenYoutubeService>
  );
}

function TemplateEditor({
  document,
}: {
  readonly document: ServiceDocument;
}): JSX.Element {
  const {service, access} = document;
  const themes = useThemes(state => state.themes);
  const [draft, setDraft] = useState<Partial<YoutubeTemplate>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const saved = service.youtube ?? EMPTY_YOUTUBE_TEMPLATE;
  const template = {...saved, ...draft};
  const dirty =
    template.title !== saved.title ||
    template.description !== saved.description ||
    (template.kakaoMessage ?? '') !== (saved.kakaoMessage ?? '');
  const disabled = busy || access === 'readOnly';

  async function save(): Promise<void> {
    const api = window.llp;
    if (api === undefined || disabled || !dirty) return;
    setBusy(true);
    setFailed(false);
    try {
      if (await saveBroadcastTemplate(api, service.id, draft)) {
        setDraft({});
      } else {
        setFailed(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <PropertyGroup title="방송 템플릿">
      <YoutubeTemplateFields
        placement="preferences"
        template={template}
        snapshot={worshipSnapshot(service, new Date(), themes)}
        disabled={disabled}
        onChange={change => setDraft({...draft, ...change})}
      />
      <PropertyControl>
        <Button
          className={styles.templateSave}
          size="md"
          disabled={disabled || !dirty}
          onClick={() => {
            save().catch((error: unknown) => {
              logFailure(
                window.llp,
                'Could not save the service template',
                error,
              );
              setFailed(true);
            });
          }}
        >
          저장
        </Button>
      </PropertyControl>
      {failed ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            방송 템플릿을 저장하지 못했습니다.
          </span>
        </PropertyControl>
      ) : null}
    </PropertyGroup>
  );
}
