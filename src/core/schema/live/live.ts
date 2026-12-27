import type {Slide, SlideTexts, VerseReference} from '../slides/slide';
import type {SlideBackground} from '../screens/theme';
import type {SlideTransition} from '../slides/slideTransition';
import type {AutoValues, SlideContent} from '../slides/slideContent';
import type {ActiveMessage, ActiveProp} from './overlayState';
import type {MacroId, ScreenId, SlideId, ThemeId, TimerId} from '../common/ids';
import type {TimerRuns} from '../tools/timerState';
import type {AudioPlayback} from '../media/audioState';
import type {ClearEffect} from './clearFade';
import type {OutputMediaProperties} from '../media/outputMedia';
import type {LiveItem, LiveItemKind, LiveThemeOutput} from './liveTheme';

/** Layer kinds from bottom to top. */
export const layerKinds = [
  'media',
  'slide',
  'prop',
  'audio',
  'message',
] as const;

/** One of `layerKinds`. */
export type LayerKind = (typeof layerKinds)[number];

/** What a clear applies to: one layer kind, or `all` for every layer. */
export type ClearTarget = LayerKind | 'all';

/** A background media choice. It refers to the media library by id only. */
export interface MediaChoice {
  readonly mediaId: string;
  readonly loop: boolean;
  readonly itemId?: string;
  readonly title?: string;
  /** The operator put it on output, apart from any slide. */
  readonly chosen?: true;
}

/** The background media on output. */
export interface MediaLayer extends MediaChoice {
  readonly properties?: OutputMediaProperties;
  /** Elapsed source seconds from the trimmed start at startedAt. */
  readonly positionSeconds?: number;
  /** Holds the timeline at positionSeconds while true. */
  readonly paused?: boolean;
  /**
   * When this background started, in milliseconds since the epoch on the main
   * process clock, so a window that opens or reloads later joins it at the
   * same point.
   */
  readonly startedAt: number;
}

/** The texts of the other slides that share the size of this one. */
export type SlidePeer = Pick<SlideContent, 'texts' | 'auto' | 'continued'>;

/** Identifies the slide and its position when it went live. */
export interface LiveSlidePosition {
  readonly itemId: string;
  readonly slideId: SlideId;
  readonly position: number;
}

export const liveSlideOrigins = [
  'navigation',
  'grid-click',
  'restore',
] as const;

/** The dispatch that last moved the live slide, retained across clears. */
export interface LiveSlideMove {
  readonly version: number;
  readonly from: LiveSlidePosition | null;
  readonly to: LiveSlidePosition;
  readonly origin: (typeof liveSlideOrigins)[number];
}

/** Where a slide opened outside the service order came from. */
export const externalSlideSources = [
  'library',
  'quick-bible',
  'quick-bible-finder',
] as const;

/** The slide on output: what it shows, and where it is in its item. */
export interface SlideLayer extends LiveSlidePosition {
  readonly source?: (typeof externalSlideSources)[number];
  readonly sequenceLength?: number;
  /** What the item is, for an item outside the open 예배 순서. */
  readonly kind?: LiveItemKind;
  readonly title?: string;
  readonly theme: ThemeId;
  readonly texts: SlideTexts;
  readonly boxOverrides?: NonNullable<Slide['boxOverrides']>;
  readonly elementFrames?: NonNullable<Slide['elementFrames']>;
  readonly auto: AutoValues;
  readonly continued?: true;
  /** The slide's own background; the theme's when absent. */
  readonly background?: SlideBackground;
  /** What the slide after this one lets it show; null for nothing. */
  readonly next: string | null;
  /** The slides of the item whose texts are sized together with this one. */
  readonly peers?: readonly SlidePeer[];
  readonly verse?: VerseReference;
  readonly transition?: SlideTransition;
  /** Wall-clock start of the currently running audience slide transition. */
  readonly transitionStartedAt?: number;
  /** Effect of the slide being left by an explicit previous command. */
  readonly reverseTransition?: SlideTransition | null;
}

/**
 * The props on output: the prop id and every active prop with its content and
 * target screens.
 */
export interface PropLayer {
  readonly propId: string;
  readonly items?: readonly ActiveProp[];
}

/**
 * The audio on output: its media id, how it plays, and where its track is on
 * the main clock.
 */
export interface AudioLayer {
  readonly properties?: OutputMediaProperties;
  readonly mediaId: string;
  readonly playback?: AudioPlayback;
}

/**
 * The messages on output: the message id and text, and every active message
 * with its routing and lifetime.
 */
export interface MessageLayer {
  readonly messageId: string;
  readonly text: string;
  readonly items?: readonly ActiveMessage[];
}

/**
 * The five layers on output, by `layerKinds`; null for a layer with nothing on
 * it.
 */
export interface LiveLayers {
  readonly media: MediaLayer | null;
  readonly slide: SlideLayer | null;
  readonly prop: PropLayer | null;
  readonly audio: AudioLayer | null;
  readonly message: MessageLayer | null;
}

/** The live output state. The main process owns it; windows receive copies. */
export interface LiveState {
  readonly item?: LiveItem | null;
  /** Whether the item button can restore its session-only stopped item. */
  readonly canRestoreItem?: boolean;
  readonly themeOutput?: LiveThemeOutput;
  /** Whether media clear hides the picture elements of the live theme. */
  readonly themePicturesCleared?: boolean;
  /** The most recently run macro in this session, if one has run. */
  readonly lastMacroId?: MacroId;
  /** Last allocated audio track version, retained across clears and batches. */
  readonly audioTrackVersion?: number;
  /** The audio layer's live volume, from 0 to 100; absent means 100. */
  readonly audioVolume?: number;
  /** The 무대 메시지 sent from 진행 도구; absent or null means none. */
  readonly stageMessage?: string | null;
  /** Increases by one on every change. Windows drop states older than the one they have. */
  readonly version: number;
  /** Asks the control renderer to commit this frame before releasing it to outputs. */
  readonly waitingForControl?: true;
  readonly blackScreen?: boolean;
  readonly slideMove?: LiveSlideMove;
  readonly layers: LiveLayers;
  /** Output on or off per screen id. A missing screen is off. */
  readonly outputs: Readonly<Record<string, boolean>>;
  /** Whether the last clear can be undone, so the 되돌리기 button can dim. */
  readonly canUndo: boolean;
  /** Clear keys with captured content available for a second press to restore. */
  readonly clearToggles?: readonly ClearTarget[];
  readonly clearEffects?: readonly ClearEffect[];
  /** The started 타이머 by id; clears never touch them. Absent means none started. */
  readonly timers?: TimerRuns;
  /** The screens showing the 테스트 패턴; clears never touch it. Absent means none. */
  readonly testPatterns?: readonly ScreenId[];
  /** The 타이머 the 무대 화면's 타이머 element shows. Absent means none. */
  readonly stageTimerId?: TimerId;
}

/** Layers with nothing on any of them. */
export function emptyLayers(): LiveLayers {
  return {
    media: null,
    slide: null,
    prop: null,
    audio: null,
    message: null,
  };
}

/**
 * The state before anything is shown: version 0, empty layers, every output
 * off, and nothing to undo.
 */
export function emptyLiveState(): LiveState {
  return {version: 0, layers: emptyLayers(), outputs: {}, canUndo: false};
}

/** Whether any screen's output is on, which pauses updates. */
export function isAnyOutputOn({outputs}: LiveState): boolean {
  return Object.values(outputs).some(on => on);
}

/** Whether any layer has content. */
export function hasAnyLayer(layers: LiveLayers): boolean {
  return layerKinds.some(kind => layers[kind] !== null);
}

/** A slide or service media is visible on an enabled output. */
export function isServiceOnScreen(state: LiveState): boolean {
  if (!isAnyOutputOn(state)) return false;
  const {slide, media} = state.layers;
  if (slide !== null) return true;
  if (media === null) return false;
  // NOTE(0913vision): Standby backgrounds share the media layer with deliberately shown media.
  const background = state.themeOutput?.background;
  return (
    state.item != null ||
    media.chosen === true ||
    media.itemId !== undefined ||
    background?.kind !== 'media' ||
    background.media !== media.mediaId
  );
}
