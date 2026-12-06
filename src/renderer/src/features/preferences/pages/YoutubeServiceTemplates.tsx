import {useEffect, useState, type JSX} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {ServiceDocument} from '@core/schema/services/contentDocuments';
import {
  EMPTY_YOUTUBE_TEMPLATE,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyControl, PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {saveBroadcastTemplate} from './saveBroadcastTemplate';
import {worshipSnapshot} from './worshipSnapshot';
import {YoutubeTemplateFields} from './YoutubeTemplateFields';
import {YoutubeTemplateDraft} from './YoutubeTemplateDraft';
import {youtubeTemplateDraftMode} from './youtubeDraftMode';
import draftStyles from './YoutubeTemplateDraft.module.css';
import styles from './YoutubePage.module.css';

interface TemplateBroadcast {
  readonly state: YoutubeState | undefined;
}

export function YoutubeServiceTemplates({
  state,
}: TemplateBroadcast): JSX.Element | null {
  const [openId, setOpenId] = useState<string | null>(null);
  const api = window.llp;
  useEffect(() => {
    if (api === undefined) return undefined;
    return followLatest(
      {read: api.service.get, subscribe: api.service.subscribe},
      {
        apply: open => setOpenId(open?.id ?? null),
        failed: error =>
          logFailure(api, 'Could not read the open service', error),
      },
    );
  }, [api]);
  return openId === null ? null : (
    <OpenTemplate key={openId} id={openId} state={state} />
  );
}

function OpenTemplate({
  id,
  state,
}: TemplateBroadcast & {readonly id: string}): JSX.Element | null {
  const api = window.llp;
  const [document, setDocument] = useState<ServiceDocument | null>(null);
  useEffect(() => {
    if (api === undefined) return undefined;
    return followLatest(
      {
        read: () => api.services.get(id),
        subscribe: apply =>
          api.services.subscribe(change => {
            if (change.serviceId === id) apply(change.document);
          }),
      },
      {
        apply: setDocument,
        failed: error =>
          logFailure(api, 'Could not read the service template', error),
      },
    );
  }, [api, id]);
  return document === null ? null : (
    <TemplateEditor
      document={document}
      broadcastLink={state?.serviceId === id ? state.link : undefined}
    />
  );
}

function TemplateEditor({
  document,
  broadcastLink,
}: {
  readonly document: ServiceDocument;
  readonly broadcastLink: string | undefined;
}): JSX.Element {
  const {service, access} = document;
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

  const snapshot = worshipSnapshot(service, new Date());
  const mode = youtubeTemplateDraftMode;
  const fields = {
    template,
    disabled,
    onChange: (change: Partial<YoutubeTemplate>) =>
      setDraft(previous => ({...previous, ...change})),
  };
  const saveButton = (
    <Button
      size="md"
      disabled={disabled || !dirty}
      onClick={() => {
        save().catch((error: unknown) => {
          logFailure(window.llp, 'Could not save the service template', error);
          setFailed(true);
        });
      }}
    >
      {mode ? '저장' : '템플릿 저장'}
    </Button>
  );
  const error = failed ? (
    <span role="alert" className={styles.error}>
      방송 템플릿을 저장하지 못했습니다.
    </span>
  ) : null;

  return (
    <PropertyGroup title="방송 템플릿">
      {mode ? (
        <>
          <YoutubeTemplateDraft
            {...fields}
            mode={mode}
            snapshot={snapshot}
            broadcastLink={broadcastLink}
          />
          <div className={draftStyles.footer}>
            {error}
            {saveButton}
          </div>
        </>
      ) : (
        <>
          <YoutubeTemplateFields {...fields} snapshot={snapshot} />
          <PropertyControl>{saveButton}</PropertyControl>
          {error ? <PropertyControl>{error}</PropertyControl> : null}
        </>
      )}
    </PropertyGroup>
  );
}
