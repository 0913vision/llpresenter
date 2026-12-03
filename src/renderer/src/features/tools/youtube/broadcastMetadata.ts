import type {LlpApi} from '@contracts/ipc/api';
import type {ServiceId} from '@core/schema/common/ids';
import {
  EMPTY_YOUTUBE_TEMPLATE,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';

const SAVE_ATTEMPTS = 3;

export function invalidMetadata(title: string, description: string): boolean {
  return broadcastMetadataReason(title, description) !== undefined;
}

export function broadcastMetadataReason(
  title: string,
  description: string,
): string | undefined {
  if (!title.trim()) return '방송 제목을 입력하십시오.';
  if (title.length > 100) return '방송 제목은 100자 이하로 입력하십시오.';
  if (description.length > 5000) {
    return '방송 설명은 5,000자 이하로 입력하십시오.';
  }
  return undefined;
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
