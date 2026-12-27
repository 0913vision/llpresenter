import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import type {ThemeFile} from '@core/schema/screens/theme';
import {changeSlides, withLabel} from '@core/slides';
import {themeOfSlide} from '@core/theme';
import {LabelMenu} from '@renderer/features/labels/LabelMenu';
import {useLabelCatalog} from '@renderer/features/labels/labels';
import {useThemes} from '@renderer/platform/documents/themes';
import {useMeasuredRows} from '@renderer/ui/lists/measure/useMeasuredRows';
import {isComposing} from '@renderer/ui/fields/ime';
import {
  focusText,
  selectInDeck,
  selectionOf,
  useDeckSelection,
  useReveal,
} from '../deckSelection';
import {visibleGridInsertionPosition} from '../gridInsertionPosition';
import type {SlideDeck} from '../slideDeck';
import {shownColumns, useSlideColumns} from './slideColumns';
import {SlideRow} from './SlideRow';
import {useSlideSurfaceMode} from './SlideSurfaceView';
import {editorScale} from '@renderer/platform/thumbnailScale';
import {useRevealInsertedSlide} from './useRevealInsertedSlide';
import {useSlideTextShortcuts} from '../texts/useSlideTextShortcuts';
import {GRID_GAP, useSlideRowWindow} from './useSlideRowWindow';
import styles from '../SlideEditor.module.css';

const NO_BOXES: readonly string[] = [];
/** The height of a row of the list without its picture, and the picture's. */
const LIST_ROW_CHROME = 53;
const LIST_PICTURE_HEIGHT = 63;
const TEXT_ROW_HEIGHT = 22;
const GRID_CELL_CHROME = 60;

/** Walk the visible columns in deck order, including rows outside the window. */
function nextField(
  input: HTMLTextAreaElement,
  {
    direction,
    tiles,
    themes,
  }: {
    readonly direction: 1 | -1;
    readonly tiles: readonly ShowTile[];
    readonly themes: ReturnType<typeof useRowThemes>;
  },
) {
  const start = tiles.findIndex(
    tile => tile.slide.id === input.dataset['slideField'],
  );
  if (start < 0) return undefined;
  for (
    let index = start;
    index >= 0 && index < tiles.length;
    index += direction
  ) {
    const slide = tiles[index]?.slide;
    if (slide === undefined) continue;
    const boxes = themes.get(slide.theme)?.boxes ?? NO_BOXES;
    const column =
      index === start
        ? boxes.findIndex(box => box === input.dataset['slideBox']) + direction
        : direction === 1
          ? 0
          : boxes.length - 1;
    const box = boxes[column];
    if (box !== undefined) return {id: slide.id, box, at: 0};
  }
  return undefined;
}

/** The theme of every slide, and the boxes of it that have a column. */
function useRowThemes(
  tiles: readonly ShowTile[],
): ReadonlyMap<
  string,
  {readonly theme: ThemeFile; readonly boxes: readonly string[]}
> {
  const themes = useThemes(view => view.themes);
  const columns = useSlideColumns();
  return useMemo(() => {
    const own = new Map<
      string,
      {readonly theme: ThemeFile; readonly boxes: readonly string[]}
    >();
    for (const {slide} of tiles) {
      if (own.has(slide.theme)) continue;
      const theme = themeOfSlide(themes, slide);
      own.set(slide.theme, {theme, boxes: shownColumns(theme, columns)});
    }
    return own;
  }, [tiles, themes, columns]);
}

/** How large the pictures of the list are. */
function scaleStyle(
  scale: number,
): CSSProperties & Readonly<Record<'--slides-scale', number>> {
  return {'--slides-scale': scale / 100};
}

function textRows({slide}: ShowTile): number {
  return Math.max(
    1,
    ...Object.values(slide.texts).map(text => text.split('\n').length),
  );
}

/** The slides of a deck as rows with their fields, or as a grid of pictures. */
export function SlideRows({
  deck,
  tiles,
  decoration,
  onOpen,
  hidden,
  onGridWidth,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  /** Drawn over the grid, such as the clips of overlays. */
  readonly decoration?: ((revision: string) => ReactNode) | undefined;
  readonly onOpen?: ((id: SlideId) => void) | undefined;
  readonly hidden: boolean;
  readonly onGridWidth: (width: number) => void;
}): JSX.Element {
  const mode = useSlideSurfaceMode();
  const scale = editorScale.use();
  const grid = mode === 'grid';
  const selection = useDeckSelection(deck);
  const reveal = useReveal();
  const catalog = useLabelCatalog();
  const rowThemes = useRowThemes(tiles);
  const onTab = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.key !== 'Tab' ||
      event.defaultPrevented ||
      isComposing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !(event.target instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    const next = nextField(event.target, {
      direction: event.shiftKey ? -1 : 1,
      tiles,
      themes: rowThemes,
    });
    if (next === undefined && !event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (next === undefined) {
      event.currentTarget.closest<HTMLElement>('[data-slide-surface]')?.focus();
    } else {
      focusText(deck.id, next);
    }
  };
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState<{
    readonly anchor: HTMLElement;
    readonly id: SlideId;
  } | null>(null);
  const ids = useMemo(() => tiles.map(tile => tile.slide.id), [tiles]);
  const {current, saveHeight} = useMeasuredRows(
    `${deck.id}:${mode}:${scale}`,
    ids,
    viewport,
  );
  const heightOf = useCallback(
    (index: number, cellWidth: number): number => {
      const tile = tiles[index];
      if (tile === undefined) return 0;
      const measured = current.values[tile.slide.id];
      if (measured !== undefined) return measured;
      return grid
        ? (cellWidth * 9) / 16 + GRID_CELL_CHROME
        : Math.max(
            LIST_ROW_CHROME + (LIST_PICTURE_HEIGHT * scale) / 100,
            40 + TEXT_ROW_HEIGHT * textRows(tile),
          );
    },
    [tiles, current, grid, scale],
  );
  const focusedIndex = useMemo(() => {
    const {focus} = selection;
    return focus?.kind === 'slide'
      ? tiles.findIndex(tile => tile.slide.id === focus.id)
      : -1;
  }, [selection, tiles]);
  const {total, offsets, columns, cellWidth, indices, setScrollTop} =
    useSlideRowWindow({
      viewport,
      content,
      count: tiles.length,
      heightOf,
      focused: focusedIndex,
      mode,
      scale,
      onGridWidth,
    });
  useRevealInsertedSlide({
    viewport,
    ids,
    offsets,
    columns,
    focused: focusedIndex,
    intent: reveal,
    hidden,
  });
  useSlideTextShortcuts(deck, {
    openLabel: (anchor, id) => setLabel({anchor, id}),
  });
  const openLabel = useCallback(
    (anchor: HTMLElement, id: SlideId): void => {
      if (!selectionOf(deck).ids.has(id)) {
        selectInDeck(deck, {type: 'click', id});
      }
      setLabel(before => (before?.anchor === anchor ? null : {anchor, id}));
    },
    [deck],
  );
  const placeOf = (index: number): CSSProperties => {
    const row = Math.floor(index / columns);
    const top = offsets[row] ?? 0;
    if (!grid) return {top};
    return {
      top,
      left: (index % columns) * (cellWidth + GRID_GAP),
      right: 'auto',
      width: cellWidth,
      boxSizing: 'border-box',
    };
  };
  const last = deck.slides.length;
  const endGap = (
    <button
      type="button"
      className={styles.endGap}
      data-slide-gap={last}
      data-caret={selection.caret === last}
      tabIndex={-1}
      aria-label="마지막 슬라이드 뒤에 삽입"
      style={
        grid && last > 0
          ? visibleGridInsertionPosition({
              index: last,
              count: last,
              leading: 0,
              columns,
              width: cellWidth,
              columnGap: GRID_GAP,
              offsets,
            })
          : undefined
      }
      onClick={event => {
        selectInDeck(deck, {type: 'gap', index: last});
        event.currentTarget
          .closest<HTMLElement>('[data-slide-surface]')
          ?.focus();
      }}
    />
  );
  return (
    <div
      ref={viewport}
      role="group"
      aria-label="슬라이드"
      className={styles.blocks}
      style={scaleStyle(scale)}
      data-slide-deck={deck.id}
      data-view={mode}
      data-slide-columns={columns}
      onKeyDown={grid ? undefined : onTab}
      onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div ref={content} className={styles.blockWindow} style={{height: total}}>
        {indices.map(index => {
          const tile = tiles[index];
          if (tile === undefined) return null;
          const {slide} = tile;
          const own = rowThemes.get(slide.theme);
          return (
            <SlideRow
              key={slide.id}
              deck={deck}
              tile={tile}
              tiles={tiles}
              index={index}
              theme={own?.theme}
              boxes={grid ? NO_BOXES : (own?.boxes ?? NO_BOXES)}
              selected={selection.ids.has(slide.id)}
              focused={focusedIndex === index}
              caret={selection.caret === index}
              grid={grid}
              column={index % columns}
              style={placeOf(index)}
              labelOpen={label?.id === slide.id}
              onLabel={openLabel}
              onHeight={saveHeight}
              onOpen={onOpen}
            />
          );
        })}
        {grid && last > 0 ? endGap : null}
        {grid
          ? decoration?.(
              `${cellWidth}:${indices.join(',')}:${offsets.join(',')}`,
            )
          : null}
      </div>
      {grid && last > 0 ? null : endGap}
      {label === null || catalog === null ? null : (
        <LabelMenu
          store={catalog}
          anchor={label.anchor}
          selected={deck.slides.find(slide => slide.id === label.id)?.label}
          onChoose={name => {
            const {ids: chosen} = selectionOf(deck);
            deck.edit(slides =>
              changeSlides(
                slides,
                chosen.has(label.id) ? chosen : new Set([label.id]),
                slide => withLabel(slide, name),
              ),
            );
          }}
          onClose={restore => {
            setLabel(null);
            if (restore) label.anchor.focus();
          }}
        />
      )}
    </div>
  );
}
