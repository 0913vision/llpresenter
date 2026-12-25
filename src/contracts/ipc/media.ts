import type {MediaId} from '@core/schema/common/ids';
import {
  parseMediaDocument,
  parseMediaEdit,
  parseMediaEditResult,
  parseMediaImportProgress,
  parseMediaImportRequest,
  parseMediaImportResult,
  refuseInvalidMediaEdit,
  type MediaDocument,
  type MediaEdit,
  type MediaEditResult,
  type MediaImportProgress,
  type MediaImportRequest,
  type MediaImportResult,
} from '@core/schema/media/mediaEdit';
import {
  parseMediaCheckRequest,
  parseMediaRefreshed,
  parseMediaRevealRequest,
  parseMediaStamps,
  parseMissingMedia,
  parseThumbnailWork,
  type MediaStamps,
  type MissingMedia,
} from '@core/schema/media/mediaFiles';
import {
  message,
  push,
  query,
  request,
  type IpcPort,
  type WindowPlatform,
} from './endpoint';

import {parseMediaFolderRequest} from '@core/schema/media/mediaPath';

/** A request about one media file. */
interface MediaFileRequest {
  readonly mediaId: MediaId;
}

/** The calls about the media list and its files. */
export const mediaEndpoints = {
  get: query<MediaDocument>('media:get', parseMediaDocument),
  edit: request<MediaEdit, MediaEditResult>('media:edit', {
    request: parseMediaEdit,
    reply: parseMediaEditResult,
    refuse: refuseInvalidMediaEdit,
  }),
  import: request<MediaImportRequest, MediaImportResult>('media:import', {
    request: parseMediaImportRequest,
    reply: parseMediaImportResult,
    refuse: refuseInvalidMediaEdit,
  }),
  changed: push<MediaDocument>('media:changed', parseMediaDocument),
  importChanged: push<MediaImportProgress>(
    'media:import:changed',
    parseMediaImportProgress,
  ),
  thumbnailWork: push('media:thumbnail:work:changed', parseThumbnailWork),
  missing: query<MissingMedia>('media:missing:get', parseMissingMedia),
  missingChanged: push<MissingMedia>(
    'media:missing:changed',
    parseMissingMedia,
  ),
  stamps: query<MediaStamps>('media:stamps:get', parseMediaStamps),
  stampsChanged: push<MediaStamps>('media:stamps:changed', parseMediaStamps),
  check: message<MediaFileRequest>('media:check', parseMediaCheckRequest),
  refresh: query<true>('media:refresh', parseMediaRefreshed),
  revealFolder: message<{readonly folder: string}>(
    'media:folder:reveal',
    parseMediaFolderRequest,
  ),
  reveal: message<MediaFileRequest>('media:reveal', parseMediaRevealRequest),
};

/** The media part of `window.llp`. */
export function mediaApi(port: IpcPort, platform: WindowPlatform) {
  const check = port.message(mediaEndpoints.check);
  const reveal = port.message(mediaEndpoints.reveal);
  return {
    /** Reads a native dropped File's path, or an empty string when unavailable. */
    pathForFile: (file: File): string => platform.pathForFile(file),
    get: port.query(mediaEndpoints.get),
    edit: port.request(mediaEndpoints.edit),
    /** Starts copy jobs; an empty success means the file dialog was cancelled. */
    import: port.request(mediaEndpoints.import),
    /**
     * Follows the media list after applied edits, with its revision.
     * @returns A function that removes the listener. Always call it.
     */
    subscribe: port.subscribe(mediaEndpoints.changed),
    /**
     * Follows one copy job's progress, including failure and cancellation.
     * @returns A function that removes the listener. Always call it.
     */
    subscribeImports: port.subscribe(mediaEndpoints.importChanged),
    subscribeThumbnailWork: port.subscribe(mediaEndpoints.thumbnailWork),
    /**
     * Reads the media whose file main can't find now. Rejects, after logging,
     * when the call fails or the answer is malformed.
     */
    missing: port.query(mediaEndpoints.missing),
    /**
     * Follows that set as main checks the files again.
     * @returns A function that removes the listener. Always call it.
     */
    subscribeMissing: port.subscribe(mediaEndpoints.missingChanged),
    /** Reads when each media file was last changed, for thumbnail addresses. */
    stamps: port.query(mediaEndpoints.stamps),
    /**
     * Follows those times as main checks the files again.
     * @returns A function that removes the listener. Always call it.
     */
    subscribeStamps: port.subscribe(mediaEndpoints.stampsChanged),
    /** Asks main to check one media file again, as after it failed to play. */
    check: (mediaId: MediaId): void => check({mediaId}),
    /**
     * Reads the media folder again now and brings the list to it (새로 고침);
     * resolves once the list follows the folder.
     */
    refresh: port.query(mediaEndpoints.refresh),
    /** Shows the media file in Explorer (파일 위치 열기). */
    revealFolder: port.message(mediaEndpoints.revealFolder),
    reveal: (mediaId: MediaId): void => reveal({mediaId}),
  };
}

/** The media part of `window.llp` as the renderer sees it. */
export type MediaApi = ReturnType<typeof mediaApi>;
