import {useState, type JSX, type ReactNode} from 'react';
import type {Service} from '@core/schema/services/service';
import {
  DEFAULT_BROADCAST_DETAILS,
  EMPTY_YOUTUBE_TEMPLATE,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {fillTemplate} from '@core/youtube';
import type {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {YoutubePrivacy} from '@renderer/features/preferences/pages/YoutubePrivacy';
import {YoutubeTemplateFields} from '@renderer/features/preferences/pages/YoutubeTemplateFields';
import {saveBroadcastTemplate} from '@renderer/features/preferences/pages/saveBroadcastTemplate';
import {worshipSnapshot} from '@renderer/features/preferences/pages/worshipSnapshot';
import {useThemes} from '@renderer/platform/documents/themes';
import {BroadcastButton} from './BroadcastButton';
import type {BroadcastActions} from './useBroadcastActions';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {broadcastMetadataReason, invalidMetadata} from './broadcastMetadata';
import styles from './YoutubeTab.module.css';
import type {DialogAction} from '@renderer/ui/popups/Dialog';

const SAVE_FAILED = '방송 템플릿을 저장하지 못했습니다.';

interface NewBroadcastProps {
  readonly service: Service;
  readonly state: YoutubeState;
  readonly connection: ReturnType<typeof useYoutube>;
  readonly readOnly: boolean;
  readonly actions: BroadcastActions;
  readonly renderDialog?:
    ((content: ReactNode, create: DialogAction) => JSX.Element) | undefined;
}

export function NewBroadcast({
  service,
  state,
  connection,
  readOnly,
  actions,
  renderDialog,
}: NewBroadcastProps): JSX.Element {
  const [draft, setDraft] = useState<Partial<YoutubeTemplate>>({});
  const themes = useThemes(state => state.themes);
  const saved = service.youtube ?? EMPTY_YOUTUBE_TEMPLATE;
  const template = {...saved, ...draft};
  const snapshot = worshipSnapshot(service, new Date(), themes);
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

  const createAction: DialogAction = {
    label: '방송 생성',
    disabled: busy || metadataReason !== undefined || (readOnly && dirty),
    title: metadataReason,
    onSelect: create,
  };
  const content = (
    <>
      <YoutubeTemplateFields
        template={template}
        snapshot={snapshot}
        disabled={locked}
        onChange={change => setDraft({...draft, ...change})}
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
            {renderDialog ? null : (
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
            )}
          </div>
        )}
      </PropertyRow>
    </>
  );
  return renderDialog ? renderDialog(content, createAction) : content;
}
