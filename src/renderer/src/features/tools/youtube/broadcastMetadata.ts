import type {LlpApi} from '@contracts/ipc/api';
import type {ServiceId} from '@core/schema/common/ids';
import {
  EMPTY_YOUTUBE_TEMPLATE,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';

const SAVE_ATTEMPTS = 3;

export function invalidMetadata(title: string, description: string): boolean {
  return !title.trim() || title.length > 100 || description.length > 5000;
}

export async function saveBroadcastTemplate(
  api: Pick<LlpApi, 'services' | 'content'>,
  id: ServiceId,
  changes: Partial<YoutubeTemplate>,
): Promise<boolean> {
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const document = await api.services.get(id);
    if (!document || document.access === 'readOnly') return false;
    const {service, revision} = document;
    const result = await api.content.edit({
      type: 'service.update',
      service: {
        ...service,
        youtube: {
          ...EMPTY_YOUTUBE_TEMPLATE,
          ...service.youtube,
          ...changes,
        },
      },
      baseRevision: revision,
    });
    if (result.ok) return true;
    if (result.error.reason !== 'stale') return false;
  }
  return false;
}
