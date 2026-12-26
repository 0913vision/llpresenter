import {
  memo,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type JSX,
} from 'react';
import {flushSync} from 'react-dom';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import type {ThemeFile} from '@core/schema/screens/theme';
import {EditorThumbnail} from './EditorThumbnail';
import {classNames} from '@renderer/ui/classNames';
import {
  isLayoutResizeActive,
  onLayoutResizeEnd,
} from '@renderer/ui/panels/layoutResize';
import {selectInDeck} from '../deckSelection';
import {EditorSlideNumber} from './EditorSlideNumber';
import type {SlideDeck} from '../slideDeck';
import {SlideTextField} from '../texts/SlideTextField';
import plate from './EditorSlidePlate.module.css';
import styles from '../SlideEditor.module.css';

interface SlideRowProps {
  readonly deck: SlideDeck;
  readonly tile: ShowTile;
  readonly tiles: readonly ShowTile[];
  readonly index: number;
  readonly theme: ThemeFile | undefined;
  /** The boxes with a field in this row; none in the grid. */
  readonly boxes: readonly string[];
  readonly selected: boolean;
  readonly focused: boolean;
  readonly caret: boolean;
  readonly grid: boolean;
  readonly column: number;
  readonly style: CSSProperties;
  readonly labelOpen: boolean;
  readonly onLabel: (anchor: HTMLElement, id: SlideId) => void;
  readonly onHeight: (id: string, height: number) => void;
  readonly onOpen?: ((id: SlideId) => void) | undefined;
}

/** One slide of the editor: its picture, and the fields of its boxes. */
export const SlideRow = memo(
  ({
    deck,
    tile,
    tiles,
    index,
    theme,
    boxes,
    selected,
    focused,
    caret,
    grid,
    column,
    style,
    labelOpen,
    onLabel,
    onHeight,
    onOpen,
  }: SlideRowProps): JSX.Element => {
    const row = useRef<HTMLDivElement>(null);
    const {slide} = tile;
    const number = index + 1;
    useLayoutEffect(() => {
      const node = row.current;
      if (node === null) return undefined;
      const measure = (): void => {
        const height = Math.ceil(node.getBoundingClientRect().height);
        if (height > 0) onHeight(slide.id, height);
      };
      measure();
      // NOTE(0913vision): The rows below move in the frame the text grows in,
      // not one frame after it.
      const observer = new ResizeObserver(() => {
        if (!isLayoutResizeActive()) flushSync(measure);
      });
      const stop = onLayoutResizeEnd(measure);
      observer.observe(node, {box: 'border-box'});
      return () => {
        stop();
        observer.disconnect();
      };
    }, [grid, onHeight, slide.id]);
    return (
      <div
        ref={row}
        className={classNames(styles.block, plate.row, grid && plate.grid)}
        style={style}
        aria-selected={selected}
        data-active={selected}
        data-focused={focused}
        data-menu-row
        data-song-slide={slide.id}
        data-slide-index={index}
        data-grid={grid || undefined}
        tabIndex={-1}
        draggable={!deck.readOnly}
        onFocusCapture={event => {
          if (selected || event.target.tabIndex < 0) return;
          selectInDeck(deck, {type: 'click', id: slide.id});
        }}
        onClick={event => {
          if (
            event.target instanceof Element &&
            event.target.closest('textarea, input, button') !== null
          ) {
            return;
          }
          selectInDeck(deck, {
            type: 'click',
            id: slide.id,
            shift: event.shiftKey,
            ctrl: event.ctrlKey || event.metaKey,
          });
        }}
        onDoubleClick={event => {
          if (
            event.target instanceof Element &&
            event.target.closest('button, textarea, input') === null &&
            (grid || event.target.closest('[data-editor-thumbnail]') !== null)
          ) {
            onOpen?.(slide.id);
          }
        }}
      >
        <button
          type="button"
          className={styles.gap}
          style={
            grid && column === 0
              ? {insetInlineStart: 0, width: 'var(--space-14)'}
              : undefined
          }
          data-caret={caret}
          data-slide-gap={index}
          tabIndex={-1}
          aria-label={`슬라이드 ${number} 앞에 삽입`}
          onClick={event => {
            event.stopPropagation();
            selectInDeck(deck, {type: 'gap', index});
            event.currentTarget
              .closest<HTMLElement>('[data-slide-surface]')
              ?.focus();
          }}
        />
        {grid ? null : (
          <EditorSlideNumber
            number={number}
            selected={selected}
            onToggle={() =>
              selectInDeck(deck, {type: 'click', id: slide.id, ctrl: true})
            }
          />
        )}
        <EditorThumbnail
          tile={tile}
          tiles={tiles}
          number={number}
          labelOpen={labelOpen}
          onLabel={
            deck.readOnly ? undefined : anchor => onLabel(anchor, slide.id)
          }
        />
        {grid ? null : (
          <div className={styles.fields}>
            {theme === undefined
              ? null
              : boxes.map(box => (
                  <SlideTextField
                    key={box}
                    deck={deck}
                    tile={tile}
                    theme={theme}
                    box={box}
                    alone={boxes.length === 1 && theme.boxes.length === 1}
                    inList
                  />
                ))}
          </div>
        )}
      </div>
    );
  },
);
