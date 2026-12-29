import {missingFonts} from '@renderer/platform/screens/missingFonts';
import {logFailure} from '@renderer/platform/logFailure';
import type {BundleOperation, BundleReply} from '@core/schema/services/bundle';
import {
  noticeTime,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';

const reasons = {
  invalid: '묶음 파일의 형식이나 내용이 올바르지 않습니다.',
  size: '묶음 파일이 너무 큽니다.',
  file: '파일을 읽거나 저장할 수 없습니다.',
};

export async function transferBundle(
  operation: BundleOperation,
  report: (notice: Notice) => void,
) {
  const llp = window.llp;
  const api = llp?.service;
  const failure = () => report(warningNotice('bundle', reasons.file));
  if (!llp || !api) {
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
  let detail: string | undefined;
  if (reply.kind === 'exported' && reply.missingMedia) {
    detail = `누락된 미디어 ${reply.missingMedia}개를 내보낼 수 없습니다.`;
  } else if (reply.kind === 'imported' && reply.themeFonts?.length) {
    try {
      const missing = missingFonts(
        reply.themeFonts,
        await llp.fonts.snapshot(),
      );
      if (missing.length) {
        detail = `이 컴퓨터에 ${missing.join(', ')} 글꼴이 없으므로 Pretendard로 표시합니다.`;
      }
    } catch (cause) {
      logFailure(llp, 'Could not check imported theme fonts', cause);
    }
  }
  report({
    key: 'bundle',
    kind: 'info',
    icon: 'download',
    time: noticeTime(),
    title,
    ...(detail ? {detail} : {}),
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
