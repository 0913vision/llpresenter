import type {LlpApi} from '@contracts/ipc/api';
import type {
  MediaImportProgress,
  MediaImportRequest,
} from '@core/schema/media/mediaEdit';
import {
  type Notice,
  noticeTime,
  warningNotice,
} from '@renderer/ui/popups/notices';

/** The title of the card of media that could not be brought in. */
export const MEDIA_IMPORT_FAILED = '미디어를 가져오지 못했습니다.';

/** The warning for a failed import, or undefined for any other progress. */
export function mediaImportFailureNotice(
  progress: MediaImportProgress,
): Notice | undefined {
  if (progress.phase !== 'failed') return undefined;
  return {
    key: `media-view:copy:${progress.mediaId}`,
    kind: 'warning',
    icon: 'warning',
    title: MEDIA_IMPORT_FAILED,
    time: noticeTime(),
    meta: [progress.fileName, progress.message],
  };
}

/** Dispatches the same import command and refusal notice for every media surface. */
export async function requestMediaImport({
  api,
  source,
  playlist,
  folder,
  onProblem,
}: {
  readonly api: Pick<LlpApi, 'media' | 'log'>;
  readonly source: MediaImportRequest['source'];
  readonly playlist: MediaImportRequest['playlist'];
  readonly folder?: string | undefined;
  readonly onProblem: (notice: Notice) => void;
}): Promise<readonly MediaImportProgress[] | null> {
  const result = await api.media
    .import({source, playlist, ...(folder === undefined ? {} : {folder})})
    .catch((error: unknown) => ({
      ok: false as const,
      error: {message: error instanceof Error ? error.message : String(error)},
    }));
  if (result.ok) return result.value;
  api.log.write({
    level: 'warn',
    message: 'Media import was refused',
    detail: result.error.message,
  });
  onProblem(warningNotice('media-view:import', MEDIA_IMPORT_FAILED));
  return null;
}
