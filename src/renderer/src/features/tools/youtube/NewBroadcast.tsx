import {useState, type JSX} from 'react';
import type {Service} from '@core/schema/services/service';
import {
  DEFAULT_BROADCAST_DETAILS,
  EMPTY_YOUTUBE_TEMPLATE,
  YOUTUBE_DESCRIPTION_TEMPLATE_MAX,
  YOUTUBE_SHARE_TEMPLATE_MAX,
  YOUTUBE_TITLE_TEMPLATE_MAX,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {fillTemplate} from '@core/youtube';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {YoutubePrivacy} from '@renderer/features/preferences/pages/YoutubePrivacy';
import {logFailure} from '@renderer/platform/logFailure';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyControl, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {invalidMetadata, saveBroadcastTemplate} from './broadcastMetadata';
import {TemplateField} from './TemplateField';
import {worshipSnapshot} from './worshipSnapshot';
import styles from './YoutubeTab.module.css';

interface NewBroadcastProps {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly readOnly: boolean;
}

export function NewBroadcast({
  service,
  state,
  connection,
  readOnly,
}: NewBroadcastProps): JSX.Element {
  const [draft, setDraft] = useState<Partial<YoutubeTemplate>>({});
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saved = service.youtube ?? EMPTY_YOUTUBE_TEMPLATE;
  const template = {...saved, ...draft};
  const snapshot = worshipSnapshot(service, new Date());
  const title = fillTemplate(template.title, snapshot);
  const description = fillTemplate(template.description, snapshot);
  const kakaoMessage = template.kakaoMessage ?? '';
  const dirty =
    template.title !== saved.title ||
    template.description !== saved.description ||
    kakaoMessage !== (saved.kakaoMessage ?? '') ||
    template.privacy !== saved.privacy;
  const {run, busy} = connection;
  const pending = busy || saving;
  const locked = pending || readOnly;
  const invalid = invalidMetadata(title, description);

  function save(onSaved?: () => void): void {
    const api = window.llp;
    if (!api || pending || readOnly) return;
    setSaving(true);
    setSaveFailed(false);
    saveBroadcastTemplate(api, service.id, draft).then(
      ok => {
        setSaving(false);
        setSaveFailed(!ok);
        if (ok) {
          setDraft({});
          onSaved?.();
        }
      },
      (cause: unknown) => {
        logFailure(
          window.llp,
          'Could not save the service broadcast template',
          cause,
        );
        setSaving(false);
        setSaveFailed(true);
      },
    );
  }

  function create(): void {
    const now = new Date();
    const current = worshipSnapshot(service, now);
    const filledTitle = fillTemplate(template.title, current);
    const filledDescription = fillTemplate(template.description, current);
    if (invalidMetadata(filledTitle, filledDescription)) return;
    const send = (): void => {
      run({
        kind: 'create',
        serviceId: service.id,
        directStart: true,
        settings: {
          ...(state.details ?? DEFAULT_BROADCAST_DETAILS),
          title: filledTitle.trim(),
          description: filledDescription,
          privacy: template.privacy,
          scheduleTime: now.toISOString(),
        },
      });
    };
    if (dirty) save(send);
    else send();
  }

  return (
    <>
      <TemplateField
        label="방송 제목"
        value={template.title}
        preview={title.trim()}
        onChange={title => setDraft({...draft, title})}
        limit={YOUTUBE_TITLE_TEMPLATE_MAX}
        disabled={locked}
      />
      <TemplateField
        label="방송 설명"
        value={template.description}
        preview={description}
        onChange={description => setDraft({...draft, description})}
        limit={YOUTUBE_DESCRIPTION_TEMPLATE_MAX}
        disabled={locked}
        multiline
      />
      <TemplateField
        label="카톡 문구"
        value={kakaoMessage}
        preview={fillTemplate(kakaoMessage, snapshot)}
        onChange={kakaoMessage => setDraft({...draft, kakaoMessage})}
        limit={YOUTUBE_SHARE_TEMPLATE_MAX}
        disabled={locked}
        multiline
      />
      <YoutubePrivacy
        value={template.privacy}
        onChange={privacy => setDraft({...draft, privacy})}
        disabled={locked}
        size="sm"
      />
      <PropertyRow label="방송">
        {({controlId}) => (
          <div id={controlId} className={styles.actions}>
            <Button size="sm" disabled>
              카톡 링크 복사
            </Button>
            <Button
              size="sm"
              disabled={locked || !dirty}
              onClick={() => save()}
            >
              템플릿 저장
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={pending || invalid}
              title={
                invalid
                  ? '방송 제목은 1~100자, 설명은 5,000자까지 입력하십시오.'
                  : undefined
              }
              onClick={create}
            >
              방송 생성
            </Button>
          </div>
        )}
      </PropertyRow>
      {saveFailed ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            방송 템플릿을 저장하지 못했습니다.
          </span>
        </PropertyControl>
      ) : null}
    </>
  );
}
