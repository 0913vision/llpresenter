import type {LlpApi} from '@contracts/ipc/api';
import type {LiveState, MediaLayer} from '@core/schema/live/live';
import {DEFAULT_CLEAR_FADE} from '@core/schema/live/clearFade';
import {mediaUrl} from '@contracts/ipc/mediaUrls';
import {BackgroundLayerView} from '@renderer/rendering/media/backgroundLayer';
import {fadeAudio} from '@renderer/rendering/media/audioFade';
import {backgroundAudible, overlayAudio} from '@core/live';
import type {MediaDocument} from '@core/schema/media/mediaEdit';

/** Plays background, media-item and overlay sound once, independently of screen windows. */
export class BackgroundAudio {
  private readonly view: BackgroundLayerView;
  private overlay: BackgroundLayerView | null = null;
  private overlayStartedAt: number | null = null;
  private readonly createOverlay: () => BackgroundLayerView;
  private state: LiveState | null = null;
  private disposed = false;
  private pictures = new Set<string>();
  private mediaRevision = -1;
  private mediaReady = false;
  private readonly stopMedia: () => void;
  private sinkId = '';
  private previous: MediaLayer | null = null;
  private previousWasBackground = false;
  private fade: {since: number; durationMs: number; cancel: () => void} | null =
    null;

  private readonly report: (message: string, error: unknown) => void;
  private readonly now: () => number;

  constructor({
    root,
    api,
    muted,
    report,
    now,
  }: {
    root: HTMLElement;
    api: LlpApi;
    muted: boolean;
    report: (message: string, error: unknown) => void;
    now: () => number;
  }) {
    this.report = report;
    this.now = now;
    this.view = new BackgroundLayerView(root, {
      mediaUrl,
      muted,
      onError: report,
    });
    this.createOverlay = () => {
      const overlay = new BackgroundLayerView(root, {
        mediaUrl,
        muted,
        onError: report,
      });
      overlay.setSink(this.sinkId);
      return overlay;
    };
    this.stopMedia = api.media.subscribe(document =>
      this.acceptMedia(document),
    );
    api.media.get().then(
      document => this.acceptMedia(document),
      (error: unknown) => {
        if (!this.disposed) {
          report('could not read background audio media', error);
          /** Keep playback available; later metadata pushes restore filtering. */
          this.mediaReady = true;
          this.draw();
        }
      },
    );
  }

  /** Plays the video sound to a device; an empty id is the Windows default. */
  setSink(sinkId: string): void {
    this.sinkId = sinkId;
    this.view.setSink(sinkId);
    this.overlay?.setSink(sinkId);
  }

  show(state: LiveState): void {
    if (state.themeOutput === undefined) return;
    this.state = state;
    this.draw();
  }

  dispose(): void {
    this.disposed = true;
    this.stopMedia();
    this.pictures.clear();
    this.fade?.cancel();
    this.view.dispose();
    this.overlay?.dispose();
  }

  private acceptMedia(document: MediaDocument): void {
    if (this.disposed || document.revision <= this.mediaRevision) return;
    this.mediaRevision = document.revision;
    this.mediaReady = true;
    // NOTE(0913vision): A picture deleted while it shows leaves the items for
    // the removed ones and is still a picture there, so this window never
    // tries to play it as sound.
    this.pictures = new Set(
      [
        ...document.value.items,
        ...(document.value.removed ?? []).map(({item}) => item),
      ]
        .filter(item => item.kind === 'image')
        .map(item => item.id),
    );
    this.draw();
  }

  private sound(media: MediaLayer | null): MediaLayer | null {
    return media !== null && this.pictures.has(media.mediaId) ? null : media;
  }

  private draw(): void {
    if (this.disposed || this.state === null || !this.mediaReady) return;
    try {
      const state = this.state;
      const overlay = this.sound(overlayAudio(state));
      if (overlay !== null) this.overlay ??= this.createOverlay();
      if (
        overlay !== null &&
        this.overlayStartedAt !== null &&
        this.overlayStartedAt !== overlay.startedAt
      ) {
        this.overlay?.show(null);
      }
      this.overlayStartedAt = overlay?.startedAt ?? null;
      this.overlay?.show(overlay);
      const {media, slide} = state.layers;
      const background = state.item?.kind !== 'media';
      const properties = media?.properties;
      const next =
        media !== null &&
        properties !== undefined &&
        backgroundAudible(state) &&
        (background || properties.audio)
          ? this.sound(
              background
                ? {...media, properties: {...properties, audio: true}}
                : media,
            )
          : null;
      const on = Object.values(state.outputs).includes(true);
      const clear =
        media === null
          ? state.clearEffects?.find(
              item =>
                item.target.kind === 'layer' && item.target.layer === 'media',
            )
          : undefined;
      // NOTE(0913vision): A slide change has no clear effect. Fade the old soundtrack once,
      // then join the latest background at its shared clock position.
      const leaving =
        this.previousWasBackground &&
        slide !== null &&
        this.previous?.mediaId !== media?.mediaId &&
        (media !== null ||
          (slide.background ?? state.themeOutput?.background)?.kind !==
            'media');
      const effect =
        clear ??
        (leaving
          ? (this.fade ?? {
              since: this.now(),
              durationMs: DEFAULT_CLEAR_FADE.durationMs,
            })
          : undefined);
      const now = this.now();
      if (
        !on ||
        effect === undefined ||
        this.previous === null ||
        effect.since + effect.durationMs <= now
      ) {
        /** A restored picture kept its position, so sound must seek again. */
        if (this.fade !== null) this.view.show(null);
        this.stopFade();
        this.previous = next;
        this.previousWasBackground = background;
        this.view.show(next);
        return;
      }
      if (
        this.fade?.since === effect.since &&
        this.fade.durationMs === effect.durationMs
      ) {
        return;
      }
      this.stopFade();
      const remaining = effect.since + effect.durationMs - now;
      const startGain = Math.min(1, remaining / effect.durationMs);
      this.view.setAudioGain(startGain);
      const cancel = fadeAudio({
        durationMs: remaining,
        now: this.now,
        gain: fraction => this.view.setAudioGain(startGain * fraction),
        end: () => {
          this.fade = null;
          this.previous = null;
          try {
            this.view.show(null);
          } finally {
            this.view.setAudioGain(1);
          }
          if (leaving) this.draw();
        },
        onError: error => this.report('could not fade background audio', error),
      });
      this.fade = {since: effect.since, durationMs: effect.durationMs, cancel};
    } catch (error) {
      this.report('could not update background audio', error);
    }
  }

  private stopFade(): void {
    if (this.fade === null) return;
    this.fade.cancel();
    this.fade = null;
    this.view.setAudioGain(1);
  }
}
