import type {SlideBackground, ThemeFrame} from '@core/schema/screens/theme';
import type {MediaLayer} from '@core/schema/live/live';
import type {
  PictureArea,
  PictureFit,
  PicturePlace,
} from '@core/schema/media/picturePlace';
import {classes} from '../classes';
import {BackgroundLayerView} from '../media/backgroundLayer';
import {backgroundPaint} from './themeBackground';
import type {ThemeDrawing} from './shownTexts';
import type {ThemeViewOptions} from './themeView';
import styles from './theme.module.css';
import {THEME_CANVAS} from '@core/schema/screens/screens';

export function resolveBackdrop(drawing: ThemeDrawing) {
  const {screen, background} = drawing;
  const element = screen.elements.find(entry => entry.kind === 'background');
  const media = shownMedia(background, drawing.media);
  const own =
    background.kind === 'media' && background.media === media?.mediaId
      ? background
      : undefined;
  return {element, media, ...pictureOf(own, media, element?.fit ?? 'fill')};
}

export class ThemeBackdrop {
  private readonly root = document.createElement('div');
  private readonly backdrop = document.createElement('div');
  private readonly canvas = document.createElement('div');
  private media: BackgroundLayerView | null = null;
  private readonly backgroundBox = document.createElement('div');
  private readonly paint = document.createElement('div');
  private readonly mediaBox = document.createElement('div');

  constructor(
    parent: HTMLElement,
    private readonly options: ThemeViewOptions,
  ) {
    this.root.dataset['themeBackdrop'] = '';
    this.root.className = styles.layer ?? '';
    this.backdrop.className = styles.layer ?? '';
    this.canvas.className = styles.canvas ?? '';
    this.canvas.style.width = `${THEME_CANVAS.width}px`;
    this.canvas.style.height = `${THEME_CANVAS.height}px`;
    this.backgroundBox.className = styles.element ?? '';
    this.paint.className = styles.layer ?? '';
    this.mediaBox.className = styles.layer ?? '';
    this.backgroundBox.classList.add(styles.background ?? '');
    this.backgroundBox.append(this.paint, this.mediaBox);
    this.canvas.append(this.backgroundBox);

    this.root.append(this.backdrop, this.canvas);
    parent.append(this.root);
  }

  draw(drawing: ThemeDrawing | null, retainStill: boolean) {
    this.canvas.hidden = drawing === null;
    if (drawing === null) {
      this.showBackground(null, false, retainStill);
      this.backdrop.style.background = 'transparent';
      return;
    }
    this.backdrop.style.background =
      this.options.transparent === true
        ? 'transparent'
        : (drawing.screen.backdrop ?? drawing.emptyColor);
    this.mediaBox.style.setProperty(
      '--output-background',
      drawing.screen.backdrop !== undefined && this.options.transparent !== true
        ? 'transparent'
        : '',
    );
    this.drawBackground(drawing, retainStill);
  }

  scale(transform: string) {
    this.canvas.style.transform = transform;
  }

  setOpacity(media: number, whole = 1) {
    this.root.style.opacity = whole === 1 ? '' : String(whole);
    this.mediaBox.style.opacity = media === 1 ? '' : String(media);
  }

  ready() {
    return this.media?.ready() ?? true;
  }

  get decodedBackground() {
    return this.media?.decodedStill;
  }

  get playingVideo() {
    const video = this.mediaBox.querySelector<HTMLVideoElement>(
      `video.${classes.shown}`,
    );
    return (
      video !== null && !this.mediaBox.hidden && !video.paused && !video.ended
    );
  }

  hold() {
    this.media?.hold();
  }

  dispose() {
    this.media?.dispose();
    this.root.remove();
  }

  private drawBackground(drawing: ThemeDrawing, retainStill: boolean): void {
    const {element, media, fit, area} = resolveBackdrop(drawing);
    const {background, standby} = drawing;
    this.backgroundBox.hidden = element === undefined;
    if (element === undefined) {
      delete this.backgroundBox.dataset['themeBackground'];
    } else this.backgroundBox.dataset['themeBackground'] = element.id;
    if (element === undefined) {
      this.showBackground(null, false, false);
      return;
    }
    frameAt(this.backgroundBox, element.frame);
    Object.assign(this.paint.style, backgroundPaint(background));

    if (media !== null && this.media === null) {
      this.media = new BackgroundLayerView(this.mediaBox, {
        mediaUrl: this.options.mediaUrl,
        previewMedia: this.options.previewMedia,
        onError: this.options.onError,
        muted: true,
        ...(this.options.mode === undefined ? {} : {mode: this.options.mode}),
      });
    }
    this.mediaBox.style.transform = placeOf(area);
    this.showBackground(
      media === null
        ? null
        : {
            ...media,
            properties: {
              ...(media.properties ?? {speed: 1, volume: 100, audio: false}),
              fit,
            },
          },
      standby ?? false,
      retainStill,
    );
  }

  private showBackground(
    media: MediaLayer | null,
    standby: boolean,
    retainStill: boolean,
  ): void {
    const decoded = this.decodedBackground;
    if (media === null && retainStill && decoded !== undefined) {
      this.mediaBox.hidden = true;
      return;
    }
    if (this.mediaBox.hidden && media !== null && media.mediaId !== decoded) {
      this.media?.show(null);
    }
    this.mediaBox.hidden = false;
    this.media?.show(media, standby);
  }
}

/** The media a background shows: the one that plays, or its first picture. */
function shownMedia(
  background: SlideBackground,
  media: MediaLayer | null | undefined,
): MediaLayer | null {
  if (media !== undefined) return media;
  return background.kind === 'media'
    ? {
        mediaId: background.media,
        loop: background.loop ?? true,
        startedAt: 0,
      }
    : null;
}

/**
 * The fit and the place of the picture a background shows. The nearest owner
 * decides all of it: the slide whose background it is, or else 미디어 속성 of
 * media the operator showed by itself. With neither, a slide's media takes
 * the theme's fit and shown media fills the screen.
 */
function pictureOf(
  own: PicturePlace | undefined,
  media: MediaLayer | null,
  themeFit: PictureFit,
): {readonly fit: PictureFit; readonly area: PictureArea | undefined} {
  const shown = media?.chosen === true;
  const place = own ?? (shown ? media.properties : undefined);
  return {
    fit: place?.fit ?? (shown ? 'fill' : themeFit),
    area: place?.area,
  };
}

/** Moves and scales a background picture from the whole of its box. */
function placeOf(area: PictureArea | undefined): string {
  return area === undefined
    ? ''
    : `translate(${area.x * 100}%, ${area.y * 100}%) scale(${area.scale})`;
}

export function frameAt(node: HTMLElement, frame: ThemeFrame): void {
  Object.assign(node.style, {
    left: `${frame.x}px`,
    top: `${frame.y}px`,
    width: `${frame.w}px`,
    height: `${frame.h}px`,
  });
}
