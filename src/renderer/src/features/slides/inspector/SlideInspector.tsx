import {useId, useState, type JSX} from 'react';
import type {ShowTile} from '@core/schema/services/showService';
import {
  boxOfTextElement,
  elementFrameKey,
  hidesNext,
  slideScreenOf,
} from '@core/slides';
import {resolveThemeScreen, themeOfSlide} from '@core/theme';
import {pictureScreen} from '@renderer/pictures/slideDrawing';
import {useThemes} from '@renderer/platform/documents/themes';
import {isHiddenBeforeItem} from '@renderer/session/show/show';
import {CanvasAlignment} from '@renderer/ui/canvas/CanvasAlignment';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {
  PropertyHistory,
  PropertySteps,
  hasPropertyDraft,
} from '@renderer/ui/fields/propertyHistory';
import {
  NEWER_FILE_REASON,
  NOTHING_TO_UNDO,
  NOTHING_TO_REDO,
} from '@renderer/platform/problemReasons';
import {PanelTabs} from '@renderer/ui/panels/Panel';
import {Properties, PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {
  focusSlides,
  focusedSlide,
  selectedSlides,
  useDeckSelection,
} from '../deckSelection';
import {
  previewNextAtEnd,
  SlidePreview,
  usePreviewScreen,
} from '../SlidePreview';
import {SlideSidePanel} from '../SlideSidePanel';
import type {SlideDeck} from '../slideDeck';
import {replayFromFields} from '../texts/useSlideText';
import {useSlideBoxSelection} from '../large/slideBoxSelection';
import {
  INSPECTOR_TABS,
  showInspectorTab,
  useInspectorTab,
} from './inspectorTab';
import {LookTab} from './LookTab';
import {BoxLook} from './BoxLook';
import {FitWarning} from './FitWarning';
import styles from './SlideInspector.module.css';
import {TextsTab} from './TextsTab';
import {TransitionTab} from './TransitionTab';

/** Whether the slide before one shows nothing of it. */
function isHiddenBefore(
  deck: SlideDeck,
  tiles: readonly ShowTile[],
  index: number,
): boolean {
  const before = tiles[index - 1];
  if (before !== undefined) {
    return hidesNext(before.slide);
  }
  return deck.item !== undefined && isHiddenBeforeItem(deck.id);
}

/** Everything of the selected slides: what it looks like, texts and settings. */
export function SlideInspector({
  deck,
  tiles,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
}): JSX.Element {
  const id = useId();
  const [steps] = useState(() => new PropertySteps());
  const properties: SlideDeck = {
    ...deck,
    edit: (change, key) => {
      if (steps.key === undefined) steps.reset();
      deck.edit(change, steps.key ?? key);
    },
    replay: kind => {
      steps.reset();
      deck.replay(kind);
    },
  };
  useWindowShortcuts(
    (['undo', 'redo'] as const).map(kind => ({
      id: `edit.${kind}`,
      context: 'song' as const,
      when: event =>
        event.target instanceof Element &&
        event.target
          .closest('[data-slide-inspector]')
          ?.getAttribute('data-slide-inspector') === id &&
        !hasPropertyDraft(event.target),
      unavailable: () => {
        if (deck.readOnly) return NEWER_FILE_REASON;
        if (kind === 'undo') return deck.canUndo ? undefined : NOTHING_TO_UNDO;
        return deck.canRedo ? undefined : NOTHING_TO_REDO;
      },
      run: () => properties.replay(kind),
    })),
  );
  const screen = usePreviewScreen();
  const selection = useDeckSelection(deck);
  const chosen = selectedSlides(deck, selection);
  const slide = focusedSlide(deck, selection);
  const index = tiles.findIndex(tile => tile.slide.id === slide?.id);
  const tile = chosen.length === 0 ? undefined : tiles[index];
  const themes = useThemes(view => view.themes);
  const theme = slide === undefined ? undefined : themeOfSlide(themes, slide);
  const nextAtEnd = previewNextAtEnd(deck, index);
  const only = chosen.length === 1 ? tile : undefined;
  const tab = useInspectorTab();
  const box = useSlideBoxSelection(state => state.box);
  const arrangement = useSlideBoxSelection(state => state.arrangement);
  const fit = useSlideBoxSelection(state => state.fit);
  const currentFit =
    fit?.deckId === deck.id && fit.slideId === only?.slide.id ? fit : null;
  const open =
    arrangement?.deckId === deck.id && arrangement.slideId === only?.slide.id
      ? arrangement
      : null;
  const screens = useThemes(view => view.screens);
  const audience = screen.views.find(view => view.role === 'audience');
  const display = pictureScreen(screens, {screenId: audience?.id});
  const element =
    box?.deckId === deck.id &&
    box.slideId === only?.slide.id &&
    theme !== undefined &&
    audience !== undefined
      ? slideScreenOf(theme, display, only.slide)?.elements.find(
          element => element.id === box.elementId,
        )
      : undefined;
  const boxElement = element?.kind === 'text' ? element : undefined;
  const boxName =
    theme === undefined || boxElement === undefined
      ? undefined
      : boxOfTextElement(theme, boxElement);
  const source =
    theme === undefined
      ? undefined
      : resolveThemeScreen(theme, display)?.source;
  const frameKey =
    theme === undefined || source === undefined || boxElement === undefined
      ? undefined
      : elementFrameKey(theme.id, source, boxElement.id);
  return (
    <SlideSidePanel label="슬라이드 속성" screen={screen}>
      {tile === undefined ? null : (
        <div
          data-slide-inspector={tab === 'texts' ? undefined : id}
          className={styles.body}
          key={tile.slide.id}
          onKeyDown={event => {
            if (tab === 'texts') replayFromFields(deck, event);
            else if (!hasPropertyDraft(event.target)) {
              replayFromFields(properties, event);
            }
          }}
        >
          <SlidePreview
            tiles={tiles}
            index={index}
            screen={screen}
            nextAtEnd={nextAtEnd}
          />
          <div className={styles.tabs}>
            <PanelTabs
              tabs={INSPECTOR_TABS}
              value={tab}
              onChange={showInspectorTab}
            />
          </div>
          <Properties>
            {tab === 'texts' ? (
              <TextsTab
                deck={deck}
                chosen={chosen}
                tiles={tiles}
                tile={only}
                theme={theme}
                hidden={isHiddenBefore(deck, tiles, index)}
              />
            ) : (
              <PropertyHistory value={{steps, focus: focusSlides}}>
                {tab === 'look' ? (
                  <>
                    {open === null ? null : (
                      <CanvasAlignment
                        count={open.count}
                        readOnlyReason={
                          deck.readOnly
                            ? NEWER_FILE_REASON
                            : open.limitReached
                              ? '이 슬라이드에서 수정할 수 있는 개체 수에 도달했습니다'
                              : undefined
                        }
                        onAlign={open.align}
                      />
                    )}
                    {boxName !== undefined &&
                    boxElement !== undefined &&
                    only !== undefined ? (
                      <BoxLook
                        key={boxElement.id}
                        deck={properties}
                        slide={only.slide}
                        name={boxName}
                        element={boxElement}
                        frameKey={frameKey}
                        fitSize={currentFit?.size}
                      />
                    ) : (
                      <>
                        {currentFit !== null && !currentFit.audience ? (
                          <PropertyGroup title={currentFit.name}>
                            <FitWarning size={currentFit.size} />
                          </PropertyGroup>
                        ) : null}
                        <LookTab deck={properties} chosen={chosen} />
                      </>
                    )}
                  </>
                ) : (
                  <TransitionTab deck={properties} chosen={chosen} />
                )}
              </PropertyHistory>
            )}
          </Properties>
        </div>
      )}
    </SlideSidePanel>
  );
}
