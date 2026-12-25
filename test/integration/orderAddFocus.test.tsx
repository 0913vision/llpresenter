import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {expect, it, onTestFinished, vi} from 'vitest';
import {panelApi} from '@fixtures/contracts/ipc/bibleApi';
import {lookupRequest} from '@fixtures/core/bibleLookups';
import {themes} from '@fixtures/core/themeOutput';
import {
  setup,
  transfer,
} from '@fixtures/renderer/features/service/order/serviceOrderEditingFixtures';
import {ELEMENT_DRAG_MIME} from '@renderer/features/service/items/newItems';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {PrepPalette} from '@renderer/features/service/items/PrepPalette';
import {ServiceQuickAdd} from '@renderer/features/service/items/QuickAdd';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {useThemes} from '@renderer/platform/documents/themes';
import {useShow} from '@renderer/session/show/showStore';

vi.mock('@renderer/features/bible/makePassageSlides', () => ({
  makePassageSlides: () => Promise.resolve([]),
}));

function setupOrder() {
  const previous = useThemes.getState().themes;
  useThemes.setState({themes: themes()});
  onTestFinished(() => {
    useThemes.setState({themes: previous});
    delete window.llp;
  });
  const order = setup();
  const initial = order.ids();
  const bible = panelApi();
  const document = bible.document();
  bible.push({
    ...document,
    revision: 2,
    value: {
      ...document.value,
      recents: [
        {translation: lookupRequest().translation, ref: '요한복음 3:16'},
      ],
    },
  });
  // NOTE(0913vision): The open service editor is keyed by the API that
  // setup() already subscribed to. Keep that instance for the writes.
  Object.assign(order.api.bible, bible.api.bible);
  Object.assign(order.api.settings, bible.api.settings);
  render(
    <>
      <PrepPalette
        tab="elements"
        library={null}
        onTabChange={vi.fn()}
        report={order.onProblem}
      />
      <ServiceQuickAdd onProblem={order.onProblem} />
    </>,
  );
  return {
    ...order,
    async addedRow() {
      await waitFor(() => expect(order.ids()).toHaveLength(4));
      const added = order.ids().find(id => !initial.includes(id));
      expect(added).toBeDefined();
      await waitFor(() => expect(useShow.getState().openItemId).toBe(added));
      expect(order.send).not.toHaveBeenCalled();
      return order
        .list()
        .querySelector(`[role="option"][data-value="${added}"]`);
    },
  };
}

it.each(['double click', 'Enter', 'Space'])(
  'focuses the added row after %s on the palette',
  async action => {
    const order = setupOrder();
    const button = screen.getByRole('button', {name: '광고'});
    button.focus();
    if (action === 'double click') fireEvent.doubleClick(button);
    else fireEvent.keyDown(button, {key: action === 'Space' ? ' ' : action});
    const row = await order.addedRow();
    await waitFor(() => expect(document.activeElement).toBe(row));
  },
);

it.each(['성경 구절', '설교'])(
  'focuses the new row after the %s dialog closes',
  async name => {
    const order = setupOrder();
    const user = userEvent.setup();
    await user.dblClick(screen.getByRole('button', {name}));
    if (name === '설교') {
      await user.type(
        screen.getByRole('textbox', {name: '설교 제목'}),
        'Title',
      );
    }
    await user.click(
      await screen.findByRole('button', {name: /요한복음 3:16/}),
    );
    const row = await order.addedRow();
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('focuses an element dropped from the palette onto the order table', async () => {
  const order = setupOrder();
  order.view.rerender(
    <ServiceOrderList
      workspace="prep"
      table={{
        header: null,
        footer: null,
        cellsOf: () => null,
        rowClass: undefined,
        sectionClass: undefined,
      }}
    />,
  );
  const button = screen.getByRole('button', {name: '광고'});
  button.focus();
  fireEvent.drop(order.list(), {
    dataTransfer: {...transfer('ad'), types: [ELEMENT_DRAG_MIME]},
  });
  const row = await order.addedRow();
  await waitFor(() => expect(document.activeElement).toBe(row));
});

it('returns to the palette when the passage dialog is cancelled', async () => {
  const order = setupOrder();
  const user = userEvent.setup();
  const button = screen.getByRole('button', {name: '성경 구절'});
  await user.dblClick(button);
  await screen.findByRole('dialog');
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(button);
  expect(order.ids()).toHaveLength(3);
});

it('focuses the added row from the add menu', async () => {
  const order = setupOrder();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', {name: '항목 추가'}));
  await user.click(screen.getByRole('menuitem', {name: '대기 화면'}));
  const row = await order.addedRow();
  await waitFor(() => expect(document.activeElement).toBe(row));
});

it('keeps the library row focused while choosing the added song in the order', async () => {
  const order = setupOrder();
  const library = libraryFixture();
  const user = userEvent.setup();
  render(
    <LibraryPanel
      api={library.api}
      onOpenSong={vi.fn()}
      onProblem={order.onProblem}
    />,
  );
  const opener = await screen.findByRole('option', {name: '찬송 10'});
  opener.focus();
  fireEvent.keyDown(opener, {key: 'ContextMenu'});
  await user.click(screen.getByRole('menuitem', {name: '예배 순서에 추가'}));
  await order.addedRow();
  expect(document.activeElement).toBe(opener);
});
