import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {expect, it, onTestFinished, vi} from 'vitest';
import {hasSlides} from '@core/schema/services/service';
import {lyricsSlide} from '@fixtures/core/slides';
import {themes, themeScreens} from '@fixtures/core/themeOutput';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  firstId,
  setup,
  songId,
} from '@fixtures/renderer/features/service/order/serviceOrderEditingFixtures';
import {HistoryButtons} from '@renderer/app/shell/menubar/HistoryButtons';
import {useWorkspaceServiceHistory} from '@renderer/app/shell/workspace/useWorkspaceServiceHistory';
import {useThemePanels} from '@renderer/features/screens/themes/useThemePanels';
import {SlideEditor} from '@renderer/features/slides/SlideEditor';
import {useDeckTiles, useItemDeck} from '@renderer/features/slides/slideDeck';
import {seedSlideSurfaceView} from '@renderer/features/slides/rows/SlideSurfaceView';
import {useThemes} from '@renderer/platform/documents/themes';

const report = vi.fn();

function Workspace() {
  const panels = useThemePanels(true, report);
  useWorkspaceServiceHistory(true, report);
  const deck = useItemDeck(firstId, report);
  const tiles = useDeckTiles(
    deck ?? {slides: [], source: {kind: 'song', title: 'Song'}},
    new Map(),
  );
  return (
    <main data-workspace-layout="prep">
      <HistoryButtons />
      <div inert>{panels.right}</div>
      {deck && (
        <SlideEditor
          deck={deck}
          tiles={tiles}
          header={() => null}
          onBack={vi.fn()}
        />
      )}
    </main>
  );
}

it.each(['grid', 'list'] as const)(
  'keeps undo available after leaving a %s slide field and deleting the slide',
  async view => {
    const slides = [lyricsSlide(1, 'First'), lyricsSlide(2, 'Last')];
    const order = setup('prep', false, {
      firstItem: {
        id: firstId,
        kind: 'song',
        name: 'Song',
        song: songId,
        slides,
      },
    });
    const previous = useThemes.getState();
    onTestFinished(() => {
      useThemes.setState(previous);
      delete window.llp;
    });
    useThemes.setState({themes: themes(), screens: themeScreens});
    vi.spyOn(order.api.settings, 'get').mockImplementation(({name}) =>
      Promise.resolve(
        name === 'themes'
          ? settingsDocument('themes', themes())
          : settingsDocument('screens', {screens: themeScreens}),
      ),
    );
    seedSlideSurfaceView({layout: {normal: {editorSlideView: view}}});
    render(<Workspace />);
    const user = userEvent.setup();
    const editor = within(await screen.findByRole('region', {name: '편집'}));
    const row = document.querySelector(
      '[data-song-slide][data-slide-index="1"]',
    );
    if (!(row instanceof HTMLElement)) throw new Error('Missing slide');
    await user.click(row);
    if (view === 'grid') {
      await user.keyboard('{Enter}');
      const large = editor.getByRole('group', {name: '슬라이드 편집'});
      large.setPointerCapture = vi.fn();
      const press = {pointerId: 1, isPrimary: true, button: 0, buttons: 1};
      fireEvent.pointerDown(within(large).getByText('Last'), press);
      fireEvent.pointerUp(large, press);
    } else {
      await user.click(within(row).getByRole('textbox', {name: '가사'}));
    }
    const input = document.activeElement;
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing text field');
    }
    input.setSelectionRange(input.value.length, input.value.length);
    const undo = screen.getByRole('button', {name: '실행 취소'});
    const expectUndo = () => expect(undo).toHaveProperty('disabled', false);
    const texts = () => {
      const item = order
        .document()
        .service.order.find(item => item.id === firstId);
      return item !== undefined && hasSlides(item)
        ? item.slides.map(slide => slide.texts['가사'])
        : [];
    };
    await user.keyboard('가{Escape}');
    await waitFor(() => expect(texts()).toEqual(['First', 'Last가']));
    expectUndo();
    if (view === 'grid') {
      await user.keyboard('{Escape}');
      expectUndo();
    }
    await user.keyboard('{Delete}');
    await waitFor(() => expect(texts()).toEqual(['First']));
    expectUndo();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(texts()).toEqual(['First', 'Last가']));
    expectUndo();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(texts()).toEqual(['First', 'Last']));
  },
);
