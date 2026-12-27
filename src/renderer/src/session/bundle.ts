import type {BundleOperation, BundleReply} from '@core/schema/services/bundle';
import {
  noticeTime,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';

const reasons = {
  invalid: '묶음 파일의 형식이나 내용이 올바르지 않습니다.',
  size: '묶음 파일이 너무 큽니다.',
  file: '파일을 읽거나 저장하지 못했습니다.',
};

export async function transferBundle(
  operation: BundleOperation,
  report: (notice: Notice) => void,
) {
  const api = window.llp?.service;
  const failure = () => report(warningNotice('bundle', reasons.file));
  if (!api) {
    failure();
    return;
  }
  const reply: BundleReply = await api
    .bundle(operation)
    .catch((): BundleReply => ({kind: 'failed', reason: 'file'}));
  if (reply.kind === 'cancelled') return;
  if (reply.kind === 'failed') {
    report(warningNotice('bundle', reasons[reply.reason]));
    return;
  }
  const serviceId = reply.kind === 'imported' ? reply.service : null;
  const title =
    reply.kind === 'exported'
      ? `내보냄: ${reply.name}`
      : `가져옴: 예배 ${serviceId ? 1 : 0}, 곡 ${reply.songs}, 미디어 ${reply.media}, 테마 ${reply.themes}`;
  report({
    key: 'bundle',
    kind: 'info',
    icon: 'download',
    time: noticeTime(),
    title,
    ...(reply.kind === 'exported' && reply.missingMedia
      ? {detail: `없는 미디어 ${reply.missingMedia}개는 빠졌습니다.`}
      : {}),
    ...(serviceId
      ? {
          actions: [
            {
              label: '열기',
              icon: 'folder',
              onSelect: () => {
                api.open({serviceId}).then(result => {
                  if (!result.ok) failure();
                }, failure);
              },
            },
          ],
        }
      : {}),
  });
}
