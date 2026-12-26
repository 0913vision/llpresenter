import {render} from '@testing-library/react';
import {useCallback, useMemo, useRef, useState, type JSX} from 'react';
import {
  editSelections,
  withTypedUndoStep,
  type TypedUndoStep,
} from '@core/common/undoHistory';
import type {Slide} from '@core/schema/slides/slide';
import type {SlideSource} from '@core/slides/tiles';
import {BackgroundDrop} from '@renderer/features/slides/BackgroundDrop';
import {
  deckSelection,
  restoreDeckSelection,
} from '@renderer/features/slides/deckSelection';
import {SlideEditor} from '@renderer/features/slides/SlideEditor';
import {SelectedSlideNotes} from '@renderer/features/slides/notes/SlideNotesField';
import {SlideInspector} from '@renderer/features/slides/inspector/SlideInspector';
import {showInspectorTab} from '@renderer/features/slides/inspector/inspectorTab';
import {
  useDeckTiles,
  type SlideDeck,
} from '@renderer/features/slides/slideDeck';
import {seedSlideSurfaceView} from '@renderer/features/slides/rows/SlideSurfaceView';
import {useThemes} from '@renderer/platform/documents/themes';
import type {Report} from '@renderer/session/service/serviceEdit';
import {themes, themeScreens} from '@fixtures/core/themeOutput';

const NO_COLORS = new Map();
let decks = 0;

/** The editor of a list of slides that keeps its edits and their undo. */
export function renderEditor(
  first: readonly Slide[],
  {
    restore = false,
    readOnly = false,
    grid = false,
    source = {kind: 'song', title: '새 노래'},
    onBack = () => undefined,
    report = () => undefined,
  }: {
    readonly restore?: boolean;
    readonly readOnly?: boolean;
    readonly grid?: boolean;
    readonly source?: SlideSource;
    readonly onBack?: () => void;
    readonly report?: Report;
  } = {},
) {
  useThemes.setState({themes: themes(), screens: themeScreens});
  showInspectorTab('texts');
  seedSlideSurfaceView({
    layout: {normal: {editorSlideView: grid ? 'grid' : 'list'}},
  });
  decks += 1;
  const id = `deck-${decks}`;
  const current: {slides: readonly Slide[]} = {slides: first};
  function Harness(): JSX.Element {
    interface Step extends TypedUndoStep<readonly Slide[]> {
      after: readonly Slide[];
      afterSelection: TypedUndoStep<readonly Slide[]>['beforeSelection'];
    }
    interface History {
      past: Step[];
      future: Step[];
      slides: readonly Slide[];
    }
    const [state, setState] = useState<History>({
      past: [],
      future: [],
      slides: first,
    });
    const latest = useRef(state);
    const {slides, past, future} = state;
    const publish = useCallback((next: History): void => {
      latest.current = next;
      setState(next);
    }, []);
    current.slides = slides;
    const deck = useMemo<SlideDeck>(
      () => ({
        id,
        item: undefined,
        source,
        slides,
        readOnly,
        canUndo: past.length > 0,
        canRedo: future.length > 0,
        edit: (change, key, selection) => {
          const {slides, past} = latest.current;
          const next = change(slides);
          if (next === slides) return;
          const positions = editSelections(
            deckSelection({id, slides}),
            selection,
          );
          publish({
            slides: next,
            future: [],
            past: withTypedUndoStep(past, {
              before: slides,
              after: next,
              beforeSelection: positions.before,
              afterSelection: positions.after,
              key,
              time: Date.now(),
            }).past,
          });
        },
        replay: kind => {
          const {past, future} = latest.current;
          const undo = kind === 'undo';
          const step = (undo ? past : future).at(-1);
          if (step === undefined) return;
          const next = undo ? step.before : step.after;
          publish({
            past: undo ? past.slice(0, -1) : [...past, step],
            future: undo ? [...future, step] : future.slice(0, -1),
            slides: next,
          });
          const selection = undo ? step.beforeSelection : step.afterSelection;
          if (restore && selection !== undefined) {
            restoreDeckSelection(id, selection, next);
          }
        },
      }),
      [slides, past, future, publish],
    );
    const tiles = useDeckTiles(deck, NO_COLORS);
    return (
      <BackgroundDrop deck={deck} report={report}>
        <SlideEditor
          deck={deck}
          tiles={tiles}
          header={(back, _mode, {paging}) => (
            <>
              <button type="button" onClick={back}>
                뒤로
              </button>
              {paging}
            </>
          )}
          onBack={onBack}
        />
        <SlideInspector deck={deck} tiles={tiles} />
        <SelectedSlideNotes deck={deck} />
      </BackgroundDrop>
    );
  }
  return {...render(<Harness />), current};
}

/** The texts of the slides, for comparing. */
export function textsOf(slides: readonly Slide[]) {
  return slides.map(slide => Object.values(slide.texts).join(' / '));
}
