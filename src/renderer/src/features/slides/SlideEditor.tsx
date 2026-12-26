import {
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import type {UiApi} from '@contracts/ipc/ui';
import type {ShowTile} from '@core/schema/services/showService';
import type {Slide} from '@core/schema/slides/slide';
import {assignHotKey} from '@core/slides';
import {Button} from '@renderer/ui/buttons/Button';
import {changeCanvasGrid, useCanvasGrid} from '@renderer/platform/canvasGrid';
import {CanvasGridControl} from '@renderer/ui/canvas/CanvasGridControl';
import {GridFooter} from '@renderer/ui/lists/GridFooter';
import type {MenuEntry} from '@renderer/ui/menus/menuModel';
import {ColumnMenu} from './rows/ColumnMenu';
import {addReason} from './deckCommands';
import {useNewSlide} from './useNewSlide';
import type {SlideDeck} from './slideDeck';
import {SlideHotKeyDialog} from './SlideHotKeyDialog';
import {SlideRows} from './rows/SlideRows';
import {SlideRow} from './rows/SlideRow';
import {SlideSurface} from './surface/SlideSurface';
import {SlideSurfaceView, useSlideSurfaceMode} from './rows/SlideSurfaceView';
import type {SlideSurfaceMode} from './rows/useSlideRowWindow';
import {useOpenedSlide} from './rows/useOpenedSlide';
import {LargeSlide} from './large/LargeSlide';
import {useEditorBack} from './useEditorBack';
import {requestSlideFocus} from './deckSelection';
import type {SlideId} from '@core/schema/common/ids';
import styles from './SlideEditor.module.css';

function ignoreDraftHeight(): void {
  return;
}

/** The one editor of slides, for an item of the service and for a song. */
export function SlideEditor({
  deck,
  tiles,
  header,
  add,
  extraMenu,
  decoration,
  onBack,
  ui,
  escapeFromSlideSurface = false,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  readonly header: (
    back: () => void,
    returnTo: SlideSurfaceMode | undefined,
    startTyping: (id: SlideId) => void,
  ) => ReactNode;
  /** What else can be added, such as 타이틀 or 그림. */
  readonly add?: ReactNode;
  /** Entries for the slide at a place, above the ones of every list. */
  readonly extraMenu?:
    ((index: number, onSlide: boolean) => readonly MenuEntry[]) | undefined;
  readonly decoration?: ((revision: string) => ReactNode) | undefined;
  readonly onBack: () => void;
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
  readonly escapeFromSlideSurface?: boolean | undefined;
}): JSX.Element {
  const root = useRef<HTMLElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const draft: unknown = import.meta.env.VITE_LARGE_NAV_DRAFT;
  const variant =
    draft === 'a' || draft === 'b' || draft === 'c' ? draft : undefined;
  const grid = useCanvasGrid();
  const mode = useSlideSurfaceMode();
  const [gridWidth, setGridWidth] = useState(0);
  const large = useOpenedSlide({deck, tiles, root});
  const {tile} = large;
  const back = tile === undefined ? onBack : large.close;
  const escapeInEditor = escapeFromSlideSurface && tile === undefined;
  useEditorBack(root, back, escapeInEditor);
  const [keyed, setKeyed] = useState<Slide | null>(null);
  const reason = addReason(deck);
  const newSlide = useNewSlide(
    deck,
    root,
    tile === undefined ? undefined : large.openAdded,
  );
  useLayoutEffect(() => {
    navigation.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }, [large.index, variant]);
  const keyedIndex = deck.slides.findIndex(slide => slide.id === keyed?.id);
  return (
    <section ref={root} aria-label="편집" className={styles.editor}>
      <div className={styles.content}>
        <div className={styles.headerWrap}>
          {header(back, tile === undefined ? undefined : mode, id =>
            large.openAdded(id, 'type'),
          )}
          {tile === undefined || variant === undefined ? null : (
            <div className={styles.navigationControls}>
              <Button
                aria-label={'이전 슬라이드'}
                disabled={large.index <= 0}
                onClick={() => {
                  const previous = tiles[large.index - 1];
                  if (previous) large.open(previous.slide.id);
                }}
              >
                &#8249;
              </Button>
              <span>
                {large.index + 1} / {tiles.length}
              </span>
              <Button
                aria-label={'다음 슬라이드'}
                disabled={large.index >= tiles.length - 1}
                onClick={() => {
                  const next = tiles[large.index + 1];
                  if (next) large.open(next.slide.id);
                }}
              >
                &#8250;
              </Button>
            </div>
          )}
        </div>
        <div
          className={styles.slideArea}
          data-draft={tile === undefined ? undefined : variant}
        >
          <div className={styles.gridArea} inert={tile !== undefined}>
            <SlideSurface
              key={deck.id}
              deck={deck}
              onAdd={newSlide.addAt}
              onBack={onBack}
              onOpen={large.open}
              onHotKey={setKeyed}
              extraMenu={extraMenu}
              escapeInEditor={escapeInEditor}
            >
              <SlideRows
                deck={deck}
                tiles={tiles}
                decoration={decoration}
                onOpen={large.open}
                hidden={tile !== undefined}
                onGridWidth={setGridWidth}
              />
            </SlideSurface>
          </div>
          {tile !== undefined && (variant === 'a' || variant === 'b') ? (
            <div
              ref={navigation}
              className={styles.draftNavigation}
              aria-label={'슬라이드 탐색'}
            >
              {tiles.map((entry, index) => (
                <div
                  key={entry.slide.id}
                  className={styles.draftTile}
                  onClickCapture={event => {
                    event.stopPropagation();
                    large.open(entry.slide.id);
                  }}
                >
                  <SlideRow
                    deck={deck}
                    tile={entry}
                    tiles={tiles}
                    index={index}
                    theme={undefined}
                    boxes={[]}
                    selected={index === large.index}
                    focused={false}
                    caret={false}
                    grid
                    column={0}
                    style={{}}
                    labelOpen={false}
                    onLabel={(_anchor, id) => large.open(id)}
                    onHeight={ignoreDraftHeight}
                  />
                </div>
              ))}
            </div>
          ) : null}
          {tile === undefined ? null : (
            <LargeSlide
              deck={deck}
              tiles={tiles}
              index={large.index}
              tile={tile}
              entry={large.entry}
              onOpen={large.open}
              onClose={large.close}
            />
          )}
        </div>
        <GridFooter
          count={deck.slides.length}
          zoom={
            <>
              {mode === 'list' ? <ColumnMenu tiles={tiles} /> : null}
              <SlideSurfaceView
                onReturn={() => requestSlideFocus(deck.id)}
                ui={ui}
                gridWidth={gridWidth}
                lockMode={tile !== undefined}
              />
              {tile === undefined ? null : (
                <CanvasGridControl grid={grid} onChange={changeCanvasGrid} />
              )}
            </>
          }
        >
          <Button
            variant="ghost"
            icon="plus"
            disabled={reason !== undefined}
            title={reason}
            {...newSlide.button}
          >
            슬라이드 추가
          </Button>
          {add}
        </GridFooter>
      </div>
      {keyed === null || keyedIndex < 0 ? null : (
        <SlideHotKeyDialog
          value={deck.slides[keyedIndex]?.hotKey}
          slideNumber={keyedIndex + 1}
          otherAssignments={deck.slides.flatMap((slide, index) =>
            slide.hotKey === undefined || slide.id === keyed.id
              ? []
              : [{code: slide.hotKey, slideNumber: index + 1}],
          )}
          onSave={code => {
            deck.edit(slides => assignHotKey(slides, keyed.id, code));
            return true;
          }}
          onClose={() => setKeyed(null)}
        />
      )}
    </section>
  );
}
