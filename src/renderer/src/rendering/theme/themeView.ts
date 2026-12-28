import {
  type OwnThemeScreen,
  type ThemeFill,
  type ThemeShape,
} from '@core/schema/screens/theme';
import {
  type ShapePlacement,
  type ThemePlacement,
  templateTokens,
} from '@core/theme';
import {mediaObjectFit} from '@core/media';
import {ThemeBackdrop, frameAt} from './themeBackdrop';
import {cssGradientAngle} from './gradientAngle';
import type {PreviewMediaSource} from '../media/previewMedia';

import {measuredText} from './measureRows';
import {placeTexts} from './placement';
import {isText, type ShownText, type ThemeDrawing} from './shownTexts';
import {sizeRows, writeRows} from './textRows';
import styles from './theme.module.css';
import {THEME_CANVAS} from '@core/schema/screens/screens';
import {type RenderMode} from '../layer';

export interface ThemeViewOptions {
  readonly mediaUrl: (mediaId: string) => string;
  readonly previewMedia?: PreviewMediaSource | undefined;
  readonly mode?: RenderMode;
  readonly transparent?: boolean;
  /** Scales with the `--picture-scale` of the box around it. */
  readonly cssScale?: boolean;
  readonly onError: (message: string, error: unknown) => void;
}

/** How much of each part a clear leaves visible. */
export interface ThemeOpacity {
  readonly whole?: number;
  readonly slide: number;
  readonly media: number;
  readonly pictures?: number;
}

function usesSameNodes(
  before: OwnThemeScreen | null,
  next: OwnThemeScreen,
): boolean {
  if (before === next) return true;
  if (before?.elements.length !== next.elements.length) {
    return false;
  }
  return before.elements.every((element, index) => {
    const other = next.elements[index];
    return (
      element === other ||
      (element.kind !== 'picture' &&
        element.id === other?.id &&
        element.kind === other.kind)
    );
  });
}

/**
 * Draws one screen of one slide from its theme file. The output, previews,
 * thumbnails and editors all draw with this and nothing else.
 */
export class ThemeView {
  private readonly root = document.createElement('div');
  private backdrop: ThemeBackdrop;
  private deferred = false;
  private readonly canvas = document.createElement('div');
  private readonly nodes = new Map<string, HTMLElement>();
  private readonly images = new Set<HTMLImageElement>();

  private drawing: ThemeDrawing | null = null;
  private built: OwnThemeScreen | null = null;
  private opacity: ThemeOpacity = {slide: 1, media: 1};

  constructor(
    parent: HTMLElement,
    private readonly options: ThemeViewOptions,
    backgroundParent?: HTMLElement,
  ) {
    this.root.className = styles.layer ?? '';
    this.root.dataset['themeView'] = '';
    this.backdrop = new ThemeBackdrop(backgroundParent ?? this.root, options);
    this.canvas.className = styles.canvas ?? '';
    this.canvas.dataset['themeCanvas'] = '';
    this.canvas.style.width = `${THEME_CANVAS.width}px`;
    this.canvas.style.height = `${THEME_CANVAS.height}px`;
    this.root.append(this.canvas);
    parent.append(this.root);
    this.rescale();
  }

  /** Draws a slide, or only the empty color when the theme has nothing. */
  draw(drawing: ThemeDrawing | null, retainStill = false): void {
    this.drawing = drawing;
    this.canvas.hidden = drawing === null;
    if (!this.deferred) this.backdrop.draw(drawing, retainStill);
    if (drawing === null) return;
    if (!usesSameNodes(this.built, drawing.screen)) this.build(drawing.screen);
    this.built = drawing.screen;
    this.layout(drawing);
  }

  /** Lays the texts out again, when fonts arrived after they were drawn. */
  refit(): void {
    if (this.drawing !== null) this.layout(this.drawing);
  }

  setOpacity(opacity: ThemeOpacity): void {
    if (
      opacity.slide === this.opacity.slide &&
      opacity.whole === this.opacity.whole &&
      opacity.media === this.opacity.media &&
      opacity.pictures === this.opacity.pictures
    ) {
      return;
    }
    this.opacity = opacity;
    this.applyOpacity();
  }

  rescale(width?: number, height?: number): void {
    const scale =
      this.options.cssScale === true
        ? 'var(--picture-scale)'
        : String(
            Math.min(
              (width ?? this.root.clientWidth) / THEME_CANVAS.width,
              (height ?? this.root.clientHeight) / THEME_CANVAS.height,
            ),
          );
    this.canvas.style.transform = `translate(-50%, -50%) scale(${scale})`;
    this.backdrop.scale(this.canvas.style.transform);
  }

  ready(): boolean {
    return (
      this.backdrop.ready() && [...this.images].every(image => image.complete)
    );
  }

  get decodedBackground(): string | undefined {
    return this.backdrop.decodedBackground;
  }

  get playingVideo() {
    return this.backdrop.playingVideo;
  }

  get preparingContents(): boolean {
    return this.deferred;
  }

  deferBackdrop(): void {
    this.deferred = true;
  }

  takeBackdrop(from: ThemeView): void {
    [this.backdrop, from.backdrop] = [from.backdrop, this.backdrop];
    this.deferred = false;
  }

  hold(): void {
    this.backdrop.hold();
  }

  dispose(): void {
    this.backdrop.dispose();
    this.root.remove();
  }

  private build(screen: OwnThemeScreen): void {
    this.images.clear();
    for (const node of this.nodes.values()) node.remove();
    this.nodes.clear();
    for (const element of screen.elements) {
      if (element.kind === 'background') continue;
      const node = document.createElement('div');
      node.className = styles.element ?? '';
      node.dataset['themeElement'] = element.id;
      node.dataset['kind'] = element.kind;
      if (element.kind === 'picture') {
        const image = document.createElement('img');
        image.className = styles.picture ?? '';
        image.alt = '';
        if (
          this.options.mode === 'preview' ||
          this.options.mode === 'live-preview'
        ) {
          image.decoding = 'sync';
        }
        image.style.objectFit = mediaObjectFit(element.fit);
        image.src = this.options.mediaUrl(element.media);
        this.images.add(image);
        node.append(image);
        frameAt(node, element.frame);
      }
      this.canvas.append(node);
      this.nodes.set(element.id, node);
    }
  }

  private layout(drawing: ThemeDrawing): void {
    const {texts, placement} = placeTexts(drawing);
    for (const element of drawing.screen.elements) {
      const node = this.nodes.get(element.id);
      if (node === undefined) continue;
      if (isText(element)) {
        drawText(node, texts.get(element.id), placement);
      } else if (element.kind === 'shape') {
        drawShape(node, element, {
          at: placement.shapes.get(element.id),
          opaque: drawing.opaque === true,
        });
      }
    }
    this.applyOpacity();
  }

  private applyOpacity(): void {
    const {drawing} = this;
    if (drawing === null) return;
    const {slide, media, pictures = 1} = this.opacity;
    if (!this.deferred) this.backdrop.setOpacity(media, this.opacity.whole);
    for (const element of drawing.screen.elements) {
      const node = this.nodes.get(element.id);
      if (node === undefined) continue;
      const follows =
        element.kind === 'next' ||
        (element.kind === 'text' && templateTokens(element.content).size > 0) ||
        (element.kind === 'shape' &&
          (element.around !== undefined || element.beside !== undefined));
      const opacity =
        element.kind === 'picture' ? pictures : follows ? slide : 1;
      node.style.opacity = opacity === 1 ? '' : String(opacity);
    }
  }
}

function drawText(
  node: HTMLElement,
  shown: ShownText | undefined,
  placement: ThemePlacement,
): void {
  const at =
    shown === undefined ? undefined : placement.texts.get(shown.element.id);
  node.hidden = at === undefined;
  if (shown === undefined || at === undefined) return;
  writeRows(node, shown.rows);
  node.classList.add(styles.element ?? '');
  sizeRows(node, at.size, at.keepRows);
  const {height, rows, style} = shown.element;
  const natural = measuredText(shown.rows).at(at.size, at.keepRows).height;
  const spare =
    height === undefined && rows === undefined
      ? 0
      : Math.max(0, at.h - natural);
  const offset =
    style.vAlign === 'middle'
      ? spare / 2
      : style.vAlign === 'bottom'
        ? spare
        : 0;
  Object.assign(node.style, {
    left: `${at.x}px`,
    top: `${at.y + offset}px`,
    width: `${at.w}px`,
    height: '',
  });
}

function rgba(color: string, opacity: number): string {
  return `color-mix(in srgb, ${color} ${opacity}%, transparent)`;
}

function fillStyle(fill: ThemeFill): string {
  return 'color' in fill
    ? rgba(fill.color, fill.opacity)
    : `linear-gradient(${cssGradientAngle(fill.angle)}deg, ${fill.stops
        .map(stop => `${rgba(stop.color, stop.opacity)} ${stop.position}%`)
        .join(', ')})`;
}

function drawShape(
  node: HTMLElement,
  shape: ThemeShape,
  {
    at,
    opaque,
  }: {
    readonly at: ShapePlacement | undefined;
    readonly opaque: boolean;
  },
): void {
  node.hidden = at === undefined;
  if (at === undefined) return;
  frameAt(node, at);
  // NOTE(0913vision): A thin line stays visible on a small picture.
  node.style.width = `max(${at.w}px, 1px / var(--picture-scale, 1))`;
  node.style.height = `max(${at.h}px, 1px / var(--picture-scale, 1))`;
  const {border, shadow} = shape;
  Object.assign(node.style, {
    boxSizing: 'border-box',
    background: fillStyle(opaque ? (shape.solid ?? shape.fill) : shape.fill),
    backgroundClip: 'padding-box',
    borderRadius: `${shape.radius ?? 0}px`,
    border:
      border === undefined
        ? ''
        : `${border.width}px solid ${opaque ? border.color : rgba(border.color, border.opacity)}`,
    boxShadow:
      shadow === undefined || opaque
        ? ''
        : `0 0 ${shadow.blur}px ${rgba(shadow.color, shadow.opacity)}`,
  });
}
