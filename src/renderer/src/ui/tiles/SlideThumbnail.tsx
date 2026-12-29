import type {TransitionProgress} from './transitionProgress';
import {TransitionProgressFill} from './TransitionProgressFill';
import {memo, type CSSProperties, type JSX, type ReactNode} from 'react';
import {NO_LABEL_COLOR, type LabelColor} from '@core/labels';
import {classNames} from '../classNames';
import {labelInk} from '../labels/labelInk';
import {
  MissingFileBadge,
  MissingFileMark,
  missingFileText,
} from './MissingFile';
import {
  gridMoves,
  rowMoves,
  TileList,
  type TileMoves,
  type TileSpaceKey,
  type TileListPosition,
  type TileListBaseProps,
} from '../lists/TileList';
import {titleTooltip, useTooltip} from '../popups/Tooltip';
import type {ListWorkspace} from '../lists/workspace';
import styles from './SlideThumbnail.module.css';
import badge from './SlideTransitionMark.module.css';
import {SlideTransitionMark} from './SlideTransitionMark';

const workspaceMoves: Readonly<Record<ListWorkspace, TileMoves>> = {
  show: rowMoves,
  prep: gridMoves,
};

const workspaceSpaceKey: Readonly<Record<ListWorkspace, TileSpaceKey>> = {
  show: 'pass',
  prep: 'press',
};

/** The props that both workspaces' 슬라이드 grids take. */
export interface ThumbnailGridBaseProps extends TileListPosition {
  readonly onMenu?: TileListBaseProps['onMenu'];
  /** The grid name for assistive technology, such as 슬라이드. */
  readonly label: string;
  /** Baseline columns for sizing; filled tracks when tileWidth is absent. */
  readonly columns: number;
  /** Fixed CSS-pixel tile width from thumbnailWidth; omitting it fills columns. */
  readonly tileWidth?: number | undefined;
  /** Uses the track count already calculated by a windowed grid. */
  readonly measuredTracks?: boolean | undefined;
  /**
   * The index of the selected thumbnail, which takes the Tab stop. While it is
   * `undefined`, the first thumbnail takes it.
   */
  readonly selected: number | undefined;
  readonly preventSelectionScroll?: boolean | undefined;
  /** An arrow key moved the selection; in 준비, also a click, Enter, or Space. */
  readonly onSelect: (index: number) => void;
  readonly className?: string | undefined;
  /** The `SlideThumbnail` items, in order; an index counts only these. */
  readonly children: ReactNode;
}

/** The 슬라이드 grid of 진행, where a click or Enter outputs a 슬라이드. */
export interface ShowThumbnailGridProps extends ThumbnailGridBaseProps {
  readonly workspace: 'show';
  readonly gridFocus?: boolean | undefined;
  /** Only one grid in a continuous surface takes the Tab stop. */
  readonly gridTabIndex?: 0 | -1 | undefined;
  /** A click or Enter outputs that 슬라이드. */
  readonly onOutput: (index: number) => void;
  /** A double click on a 슬라이드, when it does more than output it. */
  readonly onDoubleClick?: ((index: number) => void) | undefined;
}

/** The 슬라이드 grid of 준비, where a click or Enter only selects. */
export interface PrepThumbnailGridProps extends ThumbnailGridBaseProps {
  readonly workspace: 'prep';
}

export type ThumbnailGridProps =
  ShowThumbnailGridProps | PrepThumbnailGridProps;

interface GridStyle extends CSSProperties {
  readonly '--thumb-columns': number;
  readonly '--thumb-width'?: string | undefined;
  readonly '--thumb-tracks'?: number | undefined;
}

/**
 * The 슬라이드 grid (`ll-thumb-grid`): a listbox of `SlideThumbnail` items that Tab
 * enters once. The arrow keys move the selection; a click or Enter outputs a
 * 슬라이드 in 진행 and selects it in 준비. While focus is in the grid, it follows the
 * selection, also when 다음 슬라이드 moves it. Keyboard focus remains visible in
 * both workspaces, independently of selection and live output.
 */
export function ThumbnailGrid(props: ThumbnailGridProps): JSX.Element {
  const {workspace, columns, onSelect} = props;
  const fixedWidth =
    props.tileWidth !== undefined &&
    Number.isFinite(props.tileWidth) &&
    props.tileWidth > 0
      ? props.tileWidth
      : undefined;
  const style: GridStyle = {
    '--thumb-columns': columns,
    '--thumb-tracks': props.measuredTracks ? columns : undefined,
    '--thumb-width': fixedWidth === undefined ? undefined : `${fixedWidth}px`,
  };
  return (
    <TileList
      workspace={workspace}
      label={props.label}
      positionOffset={props.positionOffset}
      setSize={props.setSize}
      orientation={props.orientation}
      moves={
        workspace === 'show' && props.gridFocus ? {} : workspaceMoves[workspace]
      }
      columns={
        fixedWidth === undefined || props.measuredTracks ? columns : 'auto'
      }
      spaceKey={workspaceSpaceKey[workspace]}
      takesClickFocus
      preventSelectionScroll={props.preventSelectionScroll}
      gridTabIndex={workspace === 'show' ? props.gridTabIndex : undefined}
      gridFocus={props.workspace === 'show' && props.gridFocus}
      arrowsMove="selection"
      selected={props.selected}
      onSelect={onSelect}
      onMenu={props.onMenu}
      onActivate={props.workspace === 'show' ? props.onOutput : onSelect}
      onDoubleClick={
        props.workspace === 'show' ? props.onDoubleClick : undefined
      }
      className={classNames(
        styles.grid,
        fixedWidth !== undefined && styles.sized,
        props.className,
      )}
      style={style}
    >
      {props.children}
    </TileList>
  );
}

export interface SlideThumbnailProps {
  /** Stable identity used by the shared layout reflow animation. */
  readonly reflowId?: string | undefined;
  /** Editor selection surrounds the picture and number band with a quiet plate. */
  readonly selectionStyle?: 'ring' | 'plate';
  readonly transition?:
    import('@core/schema/slides/slideTransition').SlideTransition | undefined;
  readonly canvas?: ReactNode;
  /** The 슬라이드 number in the band, from 1. */
  readonly number: number;
  /** The 이름표 name; leave it out for a 슬라이드 without an 이름표. */
  readonly label?: string | undefined;
  readonly versePart?: string | undefined;
  /** Describes an unlabeled slide to assistive technology without changing its band. */
  readonly accessibleLabel?: string | undefined;
  /** The 이름표 color; `none` paints the band `label-none`. */
  readonly labelColor?: LabelColor | undefined;
  /** The lyrics, with the line breaks as written in the 슬라이드. */
  readonly text?: string | undefined;
  /**
   * The URL of an image placed in the 슬라이드 itself, or of a video's poster frame.
   * Never the song's default background.
   */
  readonly media?: string | undefined;
  /** The path of the 슬라이드 media file when it can't be found. */
  readonly missingFile?: string | undefined;
  readonly selected?: boolean | undefined;
  readonly live?: boolean | undefined;
  readonly transitionProgress?: TransitionProgress | undefined;
  /** Physical hot key code assigned to this slide, e.g. KeyA or Digit1. */
  readonly hotKey?: string | undefined;
}

/** Formats a physical key code into a compact label, e.g. KeyA to A, Digit1 to 1. */
export function formatSlideHotKey(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

/** The name assistive technology reads: number, 이름표, first line, optional hotkey. */
export function thumbnailName({
  number,
  label,
  text,
  hotKey,
}: Pick<SlideThumbnailProps, 'number' | 'label' | 'text' | 'hotKey'>): string {
  const head = label === undefined ? `${number}` : `${number} ${label}`;
  const firstLine = text?.split('\n')[0]?.trim() ?? '';
  const keyInfo =
    hotKey === undefined ? '' : `, 단축키 ${formatSlideHotKey(hotKey)}`;
  return firstLine === ''
    ? `${head}${keyInfo}`
    : `${head}, ${firstLine}${keyInfo}`;
}

function thumbnailState(live: boolean, missing: boolean): string | undefined {
  const states = [live && 'live', missing && 'warning'].filter(
    state => typeof state === 'string',
  );
  return states.length === 0 ? undefined : states.join(' ');
}

export function SlideHotKey({
  hotKey,
}: Pick<SlideThumbnailProps, 'hotKey'>): JSX.Element | null {
  return hotKey === undefined ? null : (
    <span className={classNames(badge.badge, styles.hotKey)} aria-hidden="true">
      {formatSlideHotKey(hotKey)}
    </span>
  );
}

function Canvas({
  canvas,
  text,
  media,
  missingFile,
  hotKey,
}: Pick<
  SlideThumbnailProps,
  'canvas' | 'text' | 'media' | 'missingFile' | 'hotKey'
>): JSX.Element {
  return (
    <span className={styles.canvas}>
      {missingFile !== undefined && canvas === undefined ? (
        <MissingFileMark />
      ) : (
        <>
          {canvas}
          {canvas !== undefined || media === undefined ? null : (
            <img className={styles.media} src={media} alt="" decoding="async" />
          )}
          {canvas !== undefined || text === undefined ? null : (
            <span className={styles.text}>{text}</span>
          )}
          {missingFile === undefined ? null : <MissingFileBadge />}
        </>
      )}
      <SlideHotKey hotKey={hotKey} />
    </span>
  );
}

/** The attached caption shared by thumbnail grids and editor rows. */
export function SlideThumbnailBand({
  number,
  label,
  versePart,
  labelColor = NO_LABEL_COLOR,
  transition,
}: {
  readonly number: number;
  readonly label?: string | undefined;
  readonly versePart?: string | undefined;
  readonly labelColor?: LabelColor | undefined;
  readonly transition?: SlideThumbnailProps['transition'];
}): JSX.Element {
  return (
    <span
      className={styles.band}
      style={labelInk(label ? labelColor : NO_LABEL_COLOR)}
    >
      <span className={styles.number}>{number}</span>
      {label ? (
        <span
          className={classNames(
            styles.label,
            versePart !== undefined && styles.split,
          )}
          data-chip={labelColor !== NO_LABEL_COLOR || undefined}
        >
          {versePart === undefined ? (
            label
          ) : (
            <>
              <span className={styles.reference}>
                {label.slice(0, -versePart.length)}
              </span>
              <span className={styles.part}>{versePart}</span>
            </>
          )}
        </span>
      ) : null}
      <SlideTransitionMark transition={transition} />
    </span>
  );
}

/**
 * One 슬라이드 in a `ThumbnailGrid`: a 16:9 output canvas and a 24px 이름표 band.
 * Rings show selected and live; live wins.
 */
export const SlideThumbnail = memo(
  ({
    number,
    canvas,
    label,
    versePart,
    accessibleLabel,
    labelColor = NO_LABEL_COLOR,
    text,
    media,
    missingFile,
    selected = false,
    live = false,
    transitionProgress,
    hotKey,
    transition,
    selectionStyle = 'ring',
    reflowId,
  }: SlideThumbnailProps): JSX.Element => {
    const {targetProps, tooltip} = useTooltip(
      titleTooltip(
        missingFile === undefined ? undefined : missingFileText(missingFile),
      ),
    );
    return (
      <button
        {...targetProps}
        type="button"
        role="option"
        aria-selected={selected}
        aria-label={thumbnailName({
          number,
          label: label ?? accessibleLabel,
          text,
          hotKey,
        })}
        data-live-slide={live || undefined}
        data-state={thumbnailState(live, missingFile !== undefined)}
        data-reflow-id={reflowId}
        data-selection-style={selectionStyle}
        data-color={labelColor === NO_LABEL_COLOR ? undefined : labelColor}
        className={styles.thumb}
      >
        <Canvas
          canvas={canvas}
          text={text}
          media={media}
          missingFile={missingFile}
          hotKey={hotKey}
        />
        <SlideThumbnailBand
          number={number}
          label={label}
          versePart={versePart}
          labelColor={labelColor}
          transition={transition}
        />
        {live && transitionProgress !== undefined ? (
          <span aria-hidden="true" className={styles.transitionTrack}>
            <TransitionProgressFill
              key={
                typeof transitionProgress === 'number'
                  ? 'fixed'
                  : `${transitionProgress.startedAt}:${transitionProgress.duration}`
              }
              progress={transitionProgress}
              className={styles.transitionFill}
              animatedClassName={styles.animatedTransition}
            />
          </span>
        ) : null}
        {tooltip}
      </button>
    );
  },
);
