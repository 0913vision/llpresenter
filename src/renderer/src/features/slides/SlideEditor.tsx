import {useEffect, useRef, useState, type JSX, type ReactNode} from 'react';
import type {UiApi} from '@contracts/ipc/ui';
import type {ShowTile} from '@core/schema/services/showService';
import type {Slide} from '@core/schema/slides/slide';
import {assignHotKey} from '@core/slides';
import {Button} from '@renderer/ui/buttons/Button';
import {GridFooter} from '@renderer/ui/lists/GridFooter';
import type {MenuEntry} from '@renderer/ui/menus/menuModel';
import {ColumnMenu} from './rows/ColumnMenu';
import {addReason, addSlide} from './deckCommands';
import {selectionOf, selectInDeck} from './deckSelection';
import type {SlideDeck} from './slideDeck';
import {SlideHotKeyDialog} from './SlideHotKeyDialog';
import {SlideRows} from './rows/SlideRows';
import {SlideSurface} from './surface/SlideSurface';
import {SlideSurfaceView, useSlideSurfaceView} from './rows/SlideSurfaceView';
import type {SlideSurfaceMode} from './rows/useSlideRowWindow';
import {useOpenedSlide} from './rows/useOpenedSlide';
import {LargeSlide} from './large/LargeSlide';
import {forgetOpenBoxes} from './texts/useOwnText';
import {useEditorBack} from './useEditorBack';
import styles from './SlideEditor.module.css';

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
  clearSelectionOnEscape = false,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  readonly header: (back: () => void, returnTo?: SlideSurfaceMode) => ReactNode;
  /** What else can be added, such as 타이틀 or 그림. */
  readonly add?: ReactNode;
  /** Entries for the slide at a place, above the ones of every list. */
  readonly extraMenu?: ((index: number) => readonly MenuEntry[]) | undefined;
  readonly decoration?: ((revision: string) => ReactNode) | undefined;
  readonly onBack: () => void;
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
  readonly clearSelectionOnEscape?: boolean | undefined;
}): JSX.Element {
  const root = useRef<HTMLElement>(null);
  const view = useSlideSurfaceView();
  const large = useOpenedSlide({deck, tiles, root});
  const {tile} = large;
  const back = tile === undefined ? onBack : large.close;
  const escapeInEditor = clearSelectionOnEscape && tile === undefined;
  useEditorBack(
    root,
    () => {
      if (escapeInEditor && selectionOf(deck).ids.size > 0) {
        selectInDeck(deck, {type: 'clear'});
      } else {
        back();
      }
    },
    escapeInEditor,
  );
  useEffect(() => () => forgetOpenBoxes(deck.id), [deck.id]);
  const [keyed, setKeyed] = useState<Slide | null>(null);
  const reason = addReason(deck);
  const keyedIndex = deck.slides.findIndex(slide => slide.id === keyed?.id);
  return (
    <section ref={root} aria-label="편집" className={styles.editor}>
      <div className={styles.content}>
        {header(back, tile === undefined ? undefined : view.mode)}
        <div className={styles.slideArea}>
          <div className={styles.gridArea} inert={tile !== undefined}>
            <SlideSurface
              key={deck.id}
              deck={deck}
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
              />
            </SlideSurface>
          </div>
          {tile === undefined ? null : (
            <LargeSlide
              deck={deck}
              tiles={tiles}
              index={large.index}
              tile={tile}
              onOpen={large.open}
              onClose={large.close}
            />
          )}
        </div>
        <GridFooter
          count={deck.slides.length}
          zoom={
            <>
              {view.mode === 'list' ? <ColumnMenu tiles={tiles} /> : null}
              <SlideSurfaceView ui={ui} lockMode={tile !== undefined} />
            </>
          }
        >
          <Button
            variant="ghost"
            icon="plus"
            disabled={reason !== undefined}
            title={reason}
            onClick={() => addSlide(deck)}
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
