import type {BundledPicture} from '../store/pictures/bundledPicture';
import {stat} from 'node:fs/promises';
import {relative} from 'node:path';
import {parseMediaId, type MediaId} from '@core/schema/common/ids';
import type {MediaDocument} from '@core/schema/media/mediaEdit';
import type {ThumbnailWork} from '@core/schema/media/mediaFiles';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import type {Logger} from '../base/log';
import type {Analysis, AnalysisRequest} from './mediaAnalyser';
import type {ThumbnailCache} from './thumbnailCache';

/** How many thumbnails may be made at once; one import batch. */
export const MAX_THUMBNAILS_IN_PROGRESS = MEDIA_LIMITS.importBatch;

/** Let the decoder settle after startup before trying a missing frame once. */
export const THUMBNAIL_RETRY_MS = 500;

/** What thumbnails use of the media store. */
export interface ThumbnailSource {
  readonly pictures?: readonly BundledPicture[];
  get(): MediaDocument;
  waitForFiles?(): Promise<void>;
  /** The item's absolute file, or null when its path is refused. */
  fileOf(mediaId: string): string | null;
  subscribe(listener: (document: MediaDocument) => void): () => void;
}

interface Picture {
  readonly source: ThumbnailSource;
  readonly kind: 'video' | 'image';
  readonly file: string;
}

function samePath(current: string | null, file: string): boolean {
  return (
    current !== null && (current === file || relative(current, file) === '')
  );
}

// NOTE(0913vision): A thumbnail is kept with a stamp of the file it was made
// from, its size and last-changed time, and the maker version. A change to any
// makes it stale: a file replaced by one of the same size, or by one with an older
// date (copied from an archive), counts too. A file that can't be read has no
// stamp, and its thumbnail stays.
const MAKER_VERSION = 1;

async function stampOf(file: string): Promise<string | null> {
  try {
    const {size, mtimeMs} = await stat(file);
    return `${MAKER_VERSION}:${size}:${Math.floor(mtimeMs)}`;
  } catch {
    return null;
  }
}

/** The arguments of the {@link Thumbnails} constructor. */
export interface ThumbnailsOptions {
  readonly cache: Pick<ThumbnailCache, 'fileOf' | 'put' | 'remove' | 'stampOf'>;
  readonly analyse: (request: AnalysisRequest) => Promise<Analysis>;
  readonly source: Promise<ThumbnailSource | null>;
  readonly log: Logger;
  readonly report?: (work: ThumbnailWork) => void;
}

/**
 * The media tiles' thumbnails (spec 05, "Media"): kept in the cache, made on
 * the first request through analysis when there is none, and dropped when an
 * item's file changes or the item leaves the media list. Audio has none. A
 * file that analysis refused isn't tried again until its path changes.
 */
export class Thumbnails {
  private readonly retries = new Map<MediaId, ReturnType<typeof setTimeout>>();
  private readonly making = new Map<MediaId, Promise<string | null>>();
  private readonly failed = new Map<MediaId, string>();
  private readonly files = new Map<MediaId, string | null>();
  private stopSource: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly options: ThumbnailsOptions) {}

  /** Follows the media list, so a changed or removed file loses its thumbnail. */
  async start(): Promise<void> {
    const source = await this.options.source;
    if (source === null || this.disposed || this.stopSource !== null) return;
    this.stopSource = source.subscribe(document => {
      this.follow(source, document);
    });
    this.follow(source, source.get());
  }

  /** The thumbnail file of a media id from a URL, made now when needed; null when there is none. */
  async thumbnailOf(value: string): Promise<string | null> {
    const id = parseMediaId(value);
    if (!id.ok || this.disposed) return null;
    return this.request(id.value, false);
  }

  private async request(
    mediaId: MediaId,
    retry: boolean,
  ): Promise<string | null> {
    const picture = await this.picture(mediaId);
    if (picture === null) return null;
    const path = await this.cachedOrMake(mediaId, retry, picture);
    if (path !== null || this.disposed) return path;
    // NOTE(0913vision): A move can start while the decoder is opening the file.
    await picture.source.waitForFiles?.();
    if (
      picture.source.fileOf(mediaId) === picture.file ||
      !picture.source.get().moved?.includes(mediaId)
    ) {
      return null;
    }
    const current = await this.picture(mediaId);
    return current === null ? null : this.cachedOrMake(mediaId, retry, current);
  }

  private async cachedOrMake(
    mediaId: MediaId,
    retry: boolean,
    picture: Picture,
  ): Promise<string | null> {
    const cached = await this.options.cache.fileOf(mediaId);
    if (cached !== null) {
      const [now, made] = await Promise.all([
        stampOf(picture.file),
        this.options.cache.stampOf(mediaId),
      ]);
      if (now === null || now === made) return cached;
      await this.options.cache.remove(mediaId);
    }
    const running = this.making.get(mediaId);
    if (running !== undefined) return running;
    if (this.making.size >= MAX_THUMBNAILS_IN_PROGRESS) return null;
    this.cancelRetry(mediaId);
    const made = this.make(mediaId, retry, picture).finally(() => {
      this.making.delete(mediaId);
    });
    this.making.set(mediaId, made);
    return made;
  }

  /**
   * Keeps the thumbnail an import made from a file, only while the item still
   * has that file: a relink or a delete during the import's save, or during
   * this write, drops it. Never throws.
   */
  async save(mediaId: MediaId, jpeg: Uint8Array, file: string): Promise<void> {
    const picture = await this.picture(mediaId);
    if (picture !== null && samePath(picture.file, file)) {
      await this.keep(picture, mediaId, {jpeg});
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const id of this.retries.keys()) this.cancelRetry(id);
    this.stopSource?.();
    this.stopSource = null;
  }

  private follow(source: ThumbnailSource, document: MediaDocument): void {
    const ids = new Set(
      [...document.value.items, ...(source.pictures ?? [])].map(({id}) => id),
    );
    for (const id of [...this.files.keys()]) {
      if (!ids.has(id)) this.forget(id);
    }
    const moved = new Set(document.moved);
    for (const {id} of document.value.items) {
      const file = source.fileOf(id);
      if (this.files.has(id) && this.files.get(id) !== file) {
        if (moved.has(id)) {
          this.cancelRetry(id);
          this.failed.delete(id);
        } else this.forget(id);
      }
      this.files.set(id, file);
    }
  }

  private forget(mediaId: MediaId): void {
    this.cancelRetry(mediaId);
    this.files.delete(mediaId);
    this.failed.delete(mediaId);
    this.options.cache.remove(mediaId).catch((error: unknown) => {
      this.options.log.warn('could not drop a thumbnail', error);
    });
  }

  // NOTE(0913vision): Only a current user item or an explicit bundled picture
  // with an accepted path has a thumbnail, cached or not.
  private async picture(mediaId: MediaId): Promise<Picture | null> {
    const source = await this.options.source;
    await source?.waitForFiles?.();
    const bundled = source?.pictures?.find(({id}) => id === mediaId);
    const item =
      bundled === undefined
        ? source?.get().value.items.find(({id}) => id === mediaId)
        : {...bundled, kind: 'image' as const};
    const file = source?.fileOf(mediaId) ?? null;
    if (
      this.disposed ||
      source === null ||
      item === undefined ||
      item.kind === 'audio' ||
      file === null
    ) {
      return null;
    }
    return {source, kind: item.kind, file};
  }

  private async make(
    mediaId: MediaId,
    retry: boolean,
    picture: Picture,
  ): Promise<string | null> {
    if (this.failed.get(mediaId) === picture.file) {
      return null;
    }
    this.options.report?.({mediaId, phase: 'running'});
    let phase: ThumbnailWork['phase'] = 'failed';
    try {
      const thumbnail = await this.makePicture(picture, mediaId, retry);
      phase = thumbnail === null ? 'failed' : 'done';
      return thumbnail;
    } finally {
      if (!this.disposed) {
        this.options.report?.({
          mediaId,
          phase: samePath(picture.source.fileOf(mediaId), picture.file)
            ? phase
            : 'done',
        });
      }
    }
  }

  private async makePicture(
    picture: Picture,
    mediaId: MediaId,
    retry: boolean,
  ): Promise<string | null> {
    const stamp = await stampOf(picture.file);
    const analysis = await this.options.analyse({
      file: picture.file,
      kind: picture.kind,
      thumbnail: true,
    });
    await picture.source.waitForFiles?.();
    if (
      this.disposed ||
      !samePath(picture.source.fileOf(mediaId), picture.file)
    ) {
      return null;
    }
    if (analysis.kind === 'read' && analysis.facts.thumbnail !== undefined) {
      return this.keep(picture, mediaId, {
        jpeg: analysis.facts.thumbnail,
        stamp,
      });
    }
    if (analysis.kind === 'read' && picture.kind === 'video' && !retry) {
      this.scheduleRetry(mediaId, picture);
    }
    if (
      analysis.kind === 'cant-play' ||
      (analysis.kind === 'read' && picture.kind === 'image')
    ) {
      this.remember(mediaId, picture.file);
    }
    return null;
  }

  private scheduleRetry(mediaId: MediaId, picture: Picture): void {
    const timer = setTimeout(() => {
      this.retries.delete(mediaId);
      if (!samePath(picture.source.fileOf(mediaId), picture.file)) return;
      this.request(mediaId, true).catch((error: unknown) => {
        this.options.log.warn('could not retry a video thumbnail', error);
      });
    }, THUMBNAIL_RETRY_MS);
    this.retries.set(mediaId, timer);
  }

  private cancelRetry(mediaId: MediaId): void {
    clearTimeout(this.retries.get(mediaId));
    this.retries.delete(mediaId);
  }

  // NOTE(0913vision): The file can change while the thumbnail is written, so
  // it is checked again after the write.
  private async keep(
    {source, file}: Picture,
    mediaId: MediaId,
    {jpeg, stamp}: {readonly jpeg: Uint8Array; readonly stamp?: string | null},
  ): Promise<string | null> {
    const made = stamp === undefined ? await stampOf(file) : stamp;
    const kept = await this.options.cache.put(mediaId, jpeg, made ?? undefined);
    if (samePath(source.fileOf(mediaId), file)) return kept;
    await this.options.cache.remove(mediaId);
    return null;
  }

  private remember(mediaId: MediaId, file: string): void {
    this.failed.delete(mediaId);
    this.failed.set(mediaId, file);
    const [oldest] = this.failed.keys();
    if (this.failed.size > MEDIA_LIMITS.items && oldest !== undefined) {
      this.failed.delete(oldest);
    }
  }
}
