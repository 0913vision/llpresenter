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
import {BroadcastButton} from './BroadcastButton';
import type {BroadcastActions} from './useBroadcastActions';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {
  broadcastMetadataReason,
  invalidMetadata,
  saveBroadcastTemplate,
} from './broadcastMetadata';
import {TemplateField} from './TemplateField';
import {worshipSnapshot} from './worshipSnapshot';
import styles from './YoutubeTab.module.css';

const SAVE_FAILED = '방송 템플릿을 저장하지 못했습니다.';

interface NewBroadcastProps {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly readOnly: boolean;
  readonly actions: BroadcastActions;
}

export function NewBroadcast({
  service,
  state,
  connection,
  readOnly,
  actions,
}: NewBroadcastProps): JSX.Element {
  const [draft, setDraft] = useState<Partial<YoutubeTemplate>>({});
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
  const {request} = connection;
  const {pending, perform} = actions;
  const busy = connection.busy || pending !== undefined;
  const locked = busy || readOnly;
  const metadataReason = broadcastMetadataReason(title, description);

  async function save(): Promise<boolean> {
    const api = window.llp;
    if (!api || readOnly) return false;
    const ok = await saveBroadcastTemplate(api, service.id, draft);
    if (ok) setDraft({});
    return ok;
  }

  function create(): void {
    const now = new Date();
    const current = worshipSnapshot(service, now);
    const filledTitle = fillTemplate(template.title, current);
    const filledDescription = fillTemplate(template.description, current);
    if (invalidMetadata(filledTitle, filledDescription)) return;
    perform(
      'create',
      async () => {
        if (dirty && !(await save())) return SAVE_FAILED;
        return request({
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
      },
      {success: '방송을 생성했습니다.', failure: SAVE_FAILED},
    );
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
            <BroadcastButton label="카톡 공지 복사" copyState="idle" disabled />
            <BroadcastButton
              label="템플릿 저장"
              pending={pending === 'saveTemplate'}
              disabled={locked || !dirty}
              onClick={() => {
                perform(
                  'saveTemplate',
                  async () => ((await save()) ? true : SAVE_FAILED),
                  {
                    success: '방송 템플릿을 저장했습니다.',
                    failure: SAVE_FAILED,
                  },
                );
              }}
            />
            <BroadcastButton
              label="방송 생성"
              variant="primary"
              pending={pending === 'create'}
              disabled={
                busy || metadataReason !== undefined || (readOnly && dirty)
              }
              title={metadataReason}
              onClick={create}
            />
          </div>
        )}
      </PropertyRow>
    </>
  );
}
