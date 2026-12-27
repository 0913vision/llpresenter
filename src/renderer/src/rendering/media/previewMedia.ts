import {followLatest} from '@core/common/followLatest';
import type {LlpApi} from '@contracts/ipc/api';
import {mediaUrl, thumbnailUrl} from '@contracts/ipc/mediaUrls';
import type {MediaLayer} from '@core/schema/live/live';
import {createMediaId, type MediaId} from '@core/schema/common/ids';
import {APP_PICTURE_IDS} from '@core/theme';
import type {MediaDocument} from '@core/schema/media/mediaEdit';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {MediaProgress} from '@core/schema/media/mediaProgress';

const APP_PICTURES: ReadonlySet<string> = new Set(
  Object.values(APP_PICTURE_IDS),
);
const PREVIEW_IMAGE_BYTES = 128 * 1024 * 1024;
const PREVIEW_IMAGE_COUNT = 5000;
const temporaryImages = new Map<
  string,
  {readonly url: string; readonly size: number}
>();
let temporaryImageBytes = 0;

/** Lends a bounded, temporary image to preview renderers until released. */
export function lendPreviewImage(
  blob: Blob,
): {readonly id: MediaId; readonly release: () => void} | null {
  if (
    blob.size === 0 ||
    temporaryImages.size >= PREVIEW_IMAGE_COUNT ||
    temporaryImageBytes + blob.size > PREVIEW_IMAGE_BYTES
  ) {
    return null;
  }
  const id = createMediaId(crypto.randomUUID());
  temporaryImages.set(id, {url: URL.createObjectURL(blob), size: blob.size});
  temporaryImageBytes += blob.size;
  return {
    id,
    release: () => {
      const image = temporaryImages.get(id);
      if (image === undefined) return;
      temporaryImages.delete(id);
      temporaryImageBytes -= image.size;
      URL.revokeObjectURL(image.url);
    },
  };
}

/** The address of an image that is lent to previews now. */
export function lentPreviewUrl(id: string): string | undefined {
  return temporaryImages.get(id)?.url;
}

/**
 * Whether an id names an image lent to previews now, as the backgrounds of a
 * song that is being imported until it is saved: it is there, though the
 * media list doesn't hold it yet.
 */
export function isLentPreviewImage(id: string): boolean {
  return temporaryImages.has(id);
}

/** Where a preview finds the address of a media file. */
export interface PreviewMediaSource {
  /** The picture's address, when this window already knows it. */
  readonly peek: (mediaId: string) => string | undefined;
  readonly url: (mediaId: string) => Promise<string>;
  /** Retries a failed picture when its item returns or its thumbnail is ready. */
  readonly onReturn?: (
    mediaId: string,
    draw: (url: string) => void,
  ) => () => void;
  readonly remaining: (media: MediaLayer) => number | undefined;
}

/** Images keep their original pixels; a video shows its still. */
class PreviewMediaLibrary implements PreviewMediaSource {
  private readonly retries = new Set<
    (previous: ReadonlyMap<string, MediaItem>, completed?: string) => void
  >();
  private items = new Map<string, MediaItem>();
  private revision = -1;
  private progress: MediaProgress | null = null;
  private unlock: () => void = () => undefined;
  private readonly ready = new Promise<void>(resolve => {
    this.unlock = resolve;
  });

  private following = false;

  constructor(private readonly api: LlpApi) {
    api.media.subscribeThumbnailWork(({mediaId, phase}) => {
      if (phase !== 'done' || this.items.get(mediaId)?.kind !== 'video') return;
      for (const retry of this.retries) retry(this.items, mediaId);
    });
    api.media.subscribe(document => this.accept(document));
    api.media.get().then(
      document => this.accept(document),
      () => this.unlock(),
    );
  }

  /**
   * Follows main's playback samples from the first countdown of a playing
   * video on: a window that shows none never takes the feed.
   */
  private followProgress(): void {
    if (this.following) return;
    this.following = true;
    const {live} = this.api;
    followLatest(
      {read: live.mediaProgress, subscribe: live.subscribeMediaProgress},
      {
        apply: reading => {
          this.progress = reading;
        },
      },
    );
  }

  private accept(document: MediaDocument): void {
    if (document.revision <= this.revision) return;
    this.revision = document.revision;
    const previous = this.items;
    this.items = new Map(document.value.items.map(item => [item.id, item]));
    this.unlock();
    for (const retry of this.retries) retry(previous);
  }

  onReturn(mediaId: string, draw: (url: string) => void): () => void {
    const retry = (
      previous: ReadonlyMap<string, MediaItem>,
      completed?: string,
    ): void => {
      if (
        completed === undefined ? previous.has(mediaId) : completed !== mediaId
      ) {
        return;
      }
      const url = this.peek(mediaId);
      if (url === undefined) return;
      this.retries.delete(retry);
      draw(url);
    };
    this.retries.add(retry);
    return () => this.retries.delete(retry);
  }

  peek(mediaId: string): string | undefined {
    const temporary = temporaryImages.get(mediaId);
    if (temporary !== undefined) return temporary.url;
    if (APP_PICTURES.has(mediaId)) return mediaUrl(mediaId);
    const item = this.items.get(mediaId);
    if (item === undefined || item.kind === 'audio') return undefined;
    return item.kind === 'video' ? thumbnailUrl(mediaId) : mediaUrl(mediaId);
  }

  async url(mediaId: string): Promise<string> {
    await this.ready;
    const url = this.peek(mediaId);
    if (url === undefined) {
      throw new Error('No preview picture for this media');
    }
    return url;
  }

  /** Live countdowns read main's samples; preparation stills keep their start. */
  remaining(media: MediaLayer): number | undefined {
    if (media.startedAt === 0) {
      const item = this.items.get(media.mediaId);
      return item?.kind === 'video' && item.duration !== undefined
        ? Math.max(0, item.duration - (media.positionSeconds ?? 0))
        : undefined;
    }
    this.followProgress();
    const reading = this.progress;
    if (
      reading?.mediaId !== media.mediaId ||
      reading.startedAt !== media.startedAt ||
      reading.durationSeconds === null
    ) {
      return undefined;
    }
    return Math.max(0, reading.durationSeconds - reading.positionSeconds);
  }
}

const libraries = new WeakMap<LlpApi, PreviewMediaLibrary>();

/** The media this window draws, followed once for every picture in it. */
export function previewMediaOf(
  api: LlpApi | undefined,
): PreviewMediaSource | undefined {
  if (api === undefined) return undefined;
  let library = libraries.get(api);
  if (library === undefined) {
    library = new PreviewMediaLibrary(api);
    libraries.set(api, library);
  }
  return library;
}
