import {DEFAULT_BIBLE} from '@core/bible';
import {formLookupReply} from '@fixtures/core/bibleReplies';
import {panelApi} from '@fixtures/contracts/ipc/bibleApi';
import {lastLiveCommand} from '@fixtures/renderer/session/liveCommands';
import {handleShowKey} from '@renderer/features/presentation/keyboard/showKeys';
import {BibleQuickField} from '@renderer/features/quick/BibleQuickField';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';
import {startOpenServiceSync} from '@renderer/session/service/openService';
import {lyricsSlide} from '@fixtures/core/slides';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  onTestFinished,
} from 'vitest';
import {emptyLiveState} from '@core/schema/live/live';
import {createSongId} from '@core/schema/common/ids';
import {
  LIBRARY_SEARCH_LIMITS,
  type LibrarySearchMatch,
  type LibrarySearchResult,
} from '@core/schema/songs/librarySearch';
import {SearchResultsPanel} from '@renderer/app/shell/toolbar/SearchResultsPanel';
import {
  closeSearchResults,
  showSearchResults,
  useShownSearch,
} from '@renderer/app/shell/toolbar/searchResults';
import type {ShowLibrarySong} from '@core/schema/songs/showLibrarySong';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {themes as sampleThemes} from '@fixtures/core/themeOutput';
import {sampleService} from '@fixtures/renderer/session/sampleService';
import {useLive} from '@renderer/session/live';
import {
  applyService,
  openItem,
  outputSlideOf,
} from '@renderer/session/show/show';
import {
  bibleSourceFor,
  librarySourceId,
} from '@renderer/session/show/showLibrary';
import {nextPointed} from '@renderer/ui/lists/nextPointed';
import {ToolbarSearch} from '@renderer/app/shell/toolbar/ToolbarSearch';
import {
  TOOLBAR_SEARCH_LIMIT,
  useToolbarSearch,
} from '@renderer/app/shell/toolbar/useToolbarSearch';
import {connectVerseNotices} from '@renderer/features/bible/adjacent/verseLookup';
import {lookupRequest} from '@fixtures/core/bibleLookups';
import {
  addNotice,
  removeNotice,
  type Notice,
} from '@renderer/ui/popups/notices';
import {
  fixtureItems,
  fixtureServiceId,
  itemFixture,
} from '@fixtures/renderer/features/service/items/itemFixture';
import {useShow} from '@renderer/session/show/showStore';
import {LOOKUP_TIMEOUT_MS} from '@renderer/session/lookupTimeout';

vi.mock('@renderer/rendering/outputRenderer', () => ({
  OutputRenderer: class {
    ready = () => true;
    revealIncomplete = () => undefined;
    render = vi.fn();
    dispose = vi.fn();
  },
}));

const songId = createSongId('10000000-0000-4000-8000-000000000001');
const projected: ShowLibrarySong = {
  songId,
  songRevision: 1,
  title: '새벽빛',
  readOnly: false,
  tiles: [
    {
      slide: lyricsSlide(2, ['창작한 슬라이드 줄']),
      auto: {},
      caption: null,
      labelColor: 'none',
    },
  ],
};
const matches: readonly LibrarySearchMatch[] = [
  {songId, title: '새벽빛', slideCount: 1, match: {kind: 'title'}},
  {
    songId: createSongId('10000000-0000-4000-8000-000000000002'),
    title: '아침길',
    slideCount: 3,
    match: {kind: 'lyrics', line: '창작한 후렴 줄'},
  },
];

function setup() {
  const api = mockLlpApi({
    settings: {get: async () => settingsDocument('themes', sampleThemes())},
  });
  const search = vi
    .spyOn(api.library, 'search')
    .mockImplementation(async ({query}) => ({query, matches}));
  const showSong = vi
    .spyOn(api.library, 'showSong')
    .mockResolvedValue(projected);
  const send = vi.spyOn(api.live, 'send');
  const report = vi.fn();
  window.llp = api;
  onTestFinished(startOpenServiceSync());
  return {
    api,
    search,
    showSong,
    send,
    report,
    mount: () =>
      render(<ToolbarSearch enabled addsToOrder onProblem={report} />),
  };
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('innerWidth', 1920);
  vi.stubGlobal('innerHeight', 899);
  useShow.setState({librarySong: null});
  applyService(null);
  applyService({
    ...sampleService,
    rows: sampleService.rows.map(row =>
      row.id === 'praise' ? {...row, id: fixtureItems.header} : row,
    ),
  });
  useLive.setState({
    state: emptyLiveState(),
    lastStartedItemId: null,
    commandVersion: 0,
  });
});

function setupAdding(addsToOrder = true, tab: 'prep' | 'library' = 'prep') {
  const fixture = itemFixture();
  const song = fixture.second.song;
  const api = {
    ...fixture.api,
    library: {
      ...fixture.api.library,
      search: async ({query}: {query: string}) => ({
        query,
        matches: [
          {
            songId: song.id,
            title: song.title,
            slideCount: 2,
            match: {kind: 'title' as const},
          },
        ],
      }),
    },
  };
  window.llp = api;
  onTestFinished(startOpenServiceSync());
  const current = fixture.service();
  fixture.pushService({
    ...current,
    service: {
      ...current.service,
      order: current.service.order.map(item =>
        item.id === fixtureItems.slot
          ? {id: item.id, kind: 'header', name: 'Next section'}
          : item,
      ),
    },
  });
  useShow.setState({
    serviceId: fixtureServiceId,
    readOnly: false,
    openItemId: fixtureItems.arranged,
    rows: [
      {kind: 'header', id: fixtureItems.header, title: 'First section'},
      {
        kind: 'song',
        id: fixtureItems.arranged,
        title: fixture.first.song.title,
      },
      {kind: 'song', id: fixtureItems.plain, title: song.title},
      {kind: 'header', id: fixtureItems.slot, title: 'Next section'},
      {kind: 'song', id: fixtureItems.lost, title: 'Last song'},
    ],
  });
  const report = vi.fn();
  const send = vi.spyOn(api.live, 'send');
  const open = vi.spyOn(api.library, 'showSong');
  render(
    <ToolbarSearch
      enabled
      tab={tab}
      addsToOrder={addsToOrder}
      onProblem={report}
    />,
  );
  return {...fixture, api, report, send, open};
}

it('adds the first answered song and selects the query for replacement', async () => {
  const {service, second, report} = setupAdding();
  const field = screen.getByRole<HTMLInputElement>('combobox');
  await userEvent.type(field, '노래');
  await screen.findByRole('option', {name: new RegExp(second.song.title)});
  await waitFor(() =>
    expect(screen.getByRole('listbox').getAttribute('aria-busy')).toBe('false'),
  );
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
  await waitFor(() => expect(service().service.order).toHaveLength(6));
  expect(service().service.order[2]).toMatchObject({song: second.song.id});
  expect(report).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([
    0,
    field.value.length,
  ]);
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('replaces a failed verse search warning on timeout and clears it on retry', async () => {
  const {api} = setup();
  const get = api.settings.get;
  vi.spyOn(api.settings, 'get').mockImplementation(request =>
    request.name === 'bible'
      ? Promise.resolve(
          settingsDocument('bible', {
            translations: [DEFAULT_BIBLE],
            recents: [],
          }),
        )
      : get(request),
  );
  const request = lookupRequest('요한복음 1:1');
  vi.spyOn(api.bible, 'lookup')
    .mockResolvedValueOnce({
      ...request,
      suggestions: [],
      result: {
        ok: false,
        error: {code: 'translation', message: '역본을 사용할 수 없습니다.'},
      },
    })
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockImplementation(formLookupReply);
  let cards: readonly Notice[] = [];
  const target = {
    report: (notice: Notice) => {
      cards = addNotice(cards, notice);
    },
    dismiss: (key: string) => {
      cards = removeNotice(cards, key);
    },
  };
  onTestFinished(connectVerseNotices(target));
  const {result} = renderHook(() => useToolbarSearch(true, target.report));
  const choose = () => result.current.openVerse(request, false, false);
  const initial = useShow.getState().openItemId;
  await act(async () => choose());
  expect(cards).toMatchObject([
    {
      title: '구절을 불러올 수 없습니다.',
      detail: '역본을 사용할 수 없습니다.',
    },
  ]);
  vi.useFakeTimers();
  try {
    await act(async () => {
      choose();
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS);
    });
  } finally {
    vi.useRealTimers();
  }
  expect(cards).toHaveLength(1);
  expect(cards[0]?.detail).toBeUndefined();
  expect(useShow.getState().openItemId).toBe(initial);
  await act(async () => choose());
  expect(cards).toHaveLength(0);
  await waitFor(() => expect(useShow.getState().openItemId).not.toBe(initial));
});

it('chooses the first passage when the answered list has no songs', async () => {
  const {api, search, mount} = setup();
  search.mockImplementation(async ({query}) => ({query, matches: []}));
  vi.spyOn(api.bible, 'search').mockImplementation(async request => ({
    ...request,
    count: 2,
    hits: [
      {ref: '요한복음 1:1', text: 'First'},
      {ref: '요한복음 1:2', text: 'Second'},
    ],
  }));
  const lookup = vi
    .spyOn(api.bible, 'lookup')
    .mockImplementation(() => new Promise(() => undefined));
  mount();
  const field = screen.getByRole<HTMLInputElement>('combobox');
  await userEvent.type(field, 'Invented');
  await screen.findByRole('option', {name: /First/});
  await waitFor(() =>
    expect(screen.getByRole('listbox').getAttribute('aria-busy')).toBe('false'),
  );
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
  expect(lookup).toHaveBeenCalledWith(
    expect.objectContaining({input: '요한복음 1:1'}),
  );
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);
});

it('announces an addition in the library with its undo action', async () => {
  const {second, report} = setupAdding(true, 'library');
  const field = screen.getByRole('combobox');
  await userEvent.type(field, '노래');
  await screen.findByRole('option', {name: new RegExp(second.song.title)});
  await userEvent.keyboard('{ArrowDown}{Control>}{Enter}{/Control}');
  await waitFor(() =>
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        title: `${second.song.title} 예배 순서에 추가함`,
        actions: [expect.objectContaining({label: '되돌리기'})],
      }),
    ),
  );
  expect(report).toHaveBeenCalledOnce();
});

it('leaves a stale first song alone while the next query runs', async () => {
  const {service, api, second} = setupAdding();
  const field = screen.getByRole<HTMLInputElement>('combobox');
  await userEvent.type(field, '노래');
  await screen.findByRole('option', {name: new RegExp(second.song.title)});
  const get = vi.spyOn(api.songs, 'get');
  vi.spyOn(api.library, 'search').mockImplementation(
    () => new Promise(() => undefined),
  );
  fireEvent.change(field, {target: {value: '다음'}});
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
  expect(service().service.order).toHaveLength(5);
  expect(get).not.toHaveBeenCalled();
  expect(field.selectionStart).toBe(field.value.length);
});

it.each(['section', 'end'])(
  'adds the pointed song at the %s insertion point with Ctrl Enter only once',
  async location => {
    const {service, second, send, open} = setupAdding();
    if (location === 'end') act(() => useShow.setState({openItemId: null}));
    const field = screen.getByRole('combobox', {name: '검색'});
    await userEvent.type(field, '노래');
    await screen.findByRole('option', {name: new RegExp(second.song.title)});
    expect(screen.getByText('Enter 검색 결과')).toBeDefined();
    expect(screen.getByText('Ctrl Enter 예배 순서에 추가')).toBeDefined();
    await userEvent.keyboard('{ArrowDown}');
    fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
    fireEvent.keyDown(field, {
      key: 'Enter',
      code: 'Enter',
      ctrlKey: true,
      repeat: true,
    });
    await waitFor(() => expect(service().service.order).toHaveLength(6));
    expect(
      service().service.order[location === 'section' ? 2 : 5],
    ).toMatchObject({song: second.song.id});
    expect(
      service().service.order[location === 'section' ? 4 : 3],
    ).toMatchObject({
      id: fixtureItems.slot,
      kind: 'header',
      name: 'Next section',
    });
    expect(open).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const added = service().service.order[location === 'section' ? 2 : 5];
    if (added === undefined) throw new Error('Missing added song');
    act(() =>
      useShow.setState(state => ({
        rows: [
          ...state.rows,
          {kind: 'song', id: added.id, title: second.song.title},
        ],
      })),
    );
    expect(useShow.getState().openItemId).toBe(added.id);
    expect(document.activeElement).toBe(field);
  },
);

it.each([{readOnly: true}, {serviceId: null}])(
  'keeps Ctrl Enter unavailable for %j',
  async state => {
    const {mount, api, showSong} = setup();
    const get = vi.spyOn(api.services, 'get');
    act(() => useShow.setState(state));
    mount();
    const field = screen.getByRole('combobox', {name: '검색'});
    await userEvent.type(field, '새벽');
    await screen.findByRole('option', {name: /새벽빛/});
    await userEvent.keyboard('{ArrowDown}');
    fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
    expect(get).not.toHaveBeenCalled();
    expect(showSong).not.toHaveBeenCalled();
    expect(
      screen.getByRole('listbox', {name: '곡 및 악보 검색 결과'}),
    ).toBeDefined();
  },
);

it('only opens a result in 진행, where the 예배 순서 does not change', async () => {
  const {service, second} = setupAdding(false);
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '노래');
  await screen.findByRole('option', {name: new RegExp(second.song.title)});
  expect(screen.getByText('Enter 검색 결과')).toBeDefined();
  expect(screen.queryByText(/예배 순서에 추가/u)).toBe(null);
  await userEvent.keyboard('{ArrowDown}');
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
  expect(service().service.order).toHaveLength(5);
});

it.each([
  {shiftKey: true},
  {altKey: true},
  {metaKey: true},
  {isComposing: true},
  {repeat: true},
])('ignores modified, composing or held Ctrl Enter %j', async extra => {
  const {mount, api, showSong} = setup();
  const get = vi.spyOn(api.services, 'get');
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  await userEvent.keyboard('{ArrowDown}');
  fireEvent.keyDown(field, {
    key: 'Enter',
    code: 'Enter',
    ctrlKey: true,
    ...extra,
  });
  expect(get).not.toHaveBeenCalled();
  expect(showSong).not.toHaveBeenCalled();
});

afterEach(async () => {
  cleanup();
  useShow.setState({librarySong: null});
  applyService(null);
  delete window.llp;
});

it('releases the search field only when a result is committed for editing', async () => {
  setup();
  const open = vi.fn();
  render(<ToolbarSearch enabled addsToOrder onOpenPrepSong={open} />);
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/u});
  await userEvent.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(field);
  await userEvent.keyboard('{Enter}');
  expect(open).toHaveBeenCalledWith(songId);
  expect(document.activeElement).not.toBe(field);
});

it('opens the chosen song in the library without edits or output', async () => {
  const {mount, search, showSong, send, api} = setup();
  const edit = vi.spyOn(api.content, 'edit');
  const rows = useShow.getState().rows;
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  expect(search).toHaveBeenLastCalledWith({
    query: '새벽',
    limit: TOOLBAR_SEARCH_LIMIT,
    includeScores: true,
  });
  await userEvent.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute('aria-activedescendant')).toBe(
    screen.getByRole('option', {name: /새벽빛/}).id,
  );

  await userEvent.keyboard('{Enter}');

  await waitFor(() =>
    expect(useShow.getState().openItemId).toBe(librarySourceId(songId)),
  );
  expect(showSong).toHaveBeenCalledWith({songId});
  expect(useShow.getState().rows).toBe(rows);
  expect(edit).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('drops an older query reply and bounds a reply to the toolbar limit', async () => {
  const {search, mount} = setup();
  let older: (reply: LibrarySearchResult) => void = () => undefined;
  search.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        older = resolve;
      }),
  );
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  fireEvent.focus(field);
  fireEvent.change(field, {target: {value: 'old'}});
  search.mockResolvedValueOnce({
    query: 'new',
    matches: Array.from({length: TOOLBAR_SEARCH_LIMIT + 5}, (_, index) => ({
      songId: createSongId(
        `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      ),
      title: `최신 곡 ${index}`,
      slideCount: 1,
      match: {kind: 'title'},
    })),
  });
  fireEvent.change(field, {target: {value: 'new'}});
  await waitFor(() =>
    expect(screen.getAllByRole('option')).toHaveLength(TOOLBAR_SEARCH_LIMIT),
  );
  older({query: 'old', matches});
  await waitFor(() => expect(search).toHaveResolvedTimes(2));
  expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull();
  expect(screen.getAllByRole('option')).toHaveLength(TOOLBAR_SEARCH_LIMIT);
});

it.each([
  {syllables: ['새', '새벽'], query: '새벽'},
  {syllables: ['ㅅ', 'ㅅㅂ'], query: 'ㅅㅂ'},
])(
  'searches $query while its last syllable is still composing',
  async ({syllables, query}) => {
    const {search, showSong, mount} = setup();
    mount();
    const field = screen.getByRole('combobox', {name: '검색'});
    await userEvent.click(field);
    for (const [index, value] of syllables.entries()) {
      fireEvent.compositionStart(field);
      fireEvent.change(field, {target: {value}});
      if (index < syllables.length - 1) {
        fireEvent.compositionEnd(field, {data: value});
      }
    }
    await screen.findByRole('option', {name: /새벽빛/});
    expect(search).toHaveBeenLastCalledWith({
      query,
      limit: TOOLBAR_SEARCH_LIMIT,
      includeScores: true,
    });
    fireEvent.keyDown(field, {
      key: 'ArrowDown',
      code: 'ArrowDown',
      isComposing: true,
    });
    expect(field.getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', isComposing: true});
    expect(showSong).not.toHaveBeenCalled();
    expect(
      screen.getByRole('listbox', {name: '곡 및 악보 검색 결과'}),
    ).toBeDefined();
  },
);

it.each(['prep', 'show'] as const)(
  'returns to the prior row on empty Esc in %s',
  async tab => {
    setup();
    const view = render(
      <>
        <button>Prior row</button>
        <ToolbarSearch enabled addsToOrder={tab === 'prep'} tab={tab} />
      </>,
    );
    const row = screen.getByText('Prior row');
    row.focus();
    view.rerender(
      <>
        <button>Prior row</button>
        <ToolbarSearch
          enabled
          addsToOrder={tab === 'prep'}
          tab={tab}
          focusSearch
        />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(row);
  },
);

function startLiveItem() {
  const itemId = 'song-river';
  openItem(itemId);
  const slide = outputSlideOf({itemId, index: 0});
  const next = outputSlideOf({itemId, index: 1});
  if (!slide || !next) throw Error('Missing live slides');
  const state = emptyLiveState();
  useLive.setState({state: {...state, layers: {...state.layers, slide}}});
  return next;
}

it.each(['{ArrowDown}{Enter}', '{Alt>}{Enter}{/Alt}', 'click'])(
  'returns to the prior row after opening a song in 진행 with %s',
  async action => {
    const {showSong} = setup();
    startLiveItem();
    render(
      <>
        <ServiceOrderList />
        <ToolbarSearch enabled addsToOrder={false} />
      </>,
    );
    const row = screen.getByRole('option', {name: /맑은 시냇물/});
    row.focus();
    const field = screen.getByRole('combobox');
    await userEvent.type(field, '새벽');
    const result = await screen.findByRole('option', {name: /새벽빛/});
    if (action === 'click') await userEvent.click(result);
    else await userEvent.keyboard(action);
    await waitFor(() => expect(showSong).toHaveBeenCalledWith({songId}));
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(field).toHaveProperty('value', '새벽');
    expect(
      screen.queryByRole('listbox', {name: '곡 및 악보 검색 결과'}),
    ).toBeNull();
  },
);

it('returns from a searched passage to the live row so Space advances the item', async () => {
  const {api, send} = panelApi();
  window.llp = api;
  const next = startLiveItem();
  vi.spyOn(api.library, 'search').mockImplementation(async ({query}) => ({
    query,
    matches: [],
  }));
  vi.spyOn(api.bible, 'search').mockImplementation(async request => ({
    ...request,
    count: 1,
    hits: [{ref: '요한복음 3:16', text: 'Invented verse'}],
  }));
  window.addEventListener('keydown', handleShowKey);
  onTestFinished(() => window.removeEventListener('keydown', handleShowKey));
  render(
    <>
      <ServiceOrderList />
      <ToolbarSearch enabled addsToOrder={false} />
      <BibleQuickField api={api} />
    </>,
  );
  const row = screen.getByRole('option', {name: /맑은 시냇물/});
  const user = userEvent.setup();
  const book = screen.getByRole('combobox', {name: '책'});
  await waitFor(() => expect(book).toHaveProperty('disabled', false));
  row.focus();
  const field = screen.getByRole('combobox', {name: '검색'});
  await user.click(field);
  fireEvent.change(field, {target: {value: '요 3:16'}});
  await screen.findByRole('option', {name: /요한복음/});
  await user.keyboard('{ArrowDown}{Enter}');
  await waitFor(() => {
    const state = useShow.getState();
    expect(bibleSourceFor(state, state.openItemId)?.quickKeyboardRef).toBe(
      '요한복음 3:16',
    );
  });
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', {name: '끝절'}),
    ),
  );
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(
    screen.getByRole('combobox', {name: '책'}),
  );
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(row);
  expect(
    screen.queryByRole('listbox', {name: '곡 및 악보 검색 결과'}),
  ).toBeNull();
  await user.keyboard(' ');
  await waitFor(() =>
    expect(lastLiveCommand(send.mock.calls.at(-1)?.[0])).toMatchObject({
      type: 'slide.show',
      slide: {slideId: next.slideId},
    }),
  );
});

it('keeps the empty list open without shortcuts when no results match', async () => {
  const {search, showSong} = setup();
  search.mockImplementation(async ({query}) => ({query, matches: []}));
  render(<ToolbarSearch enabled addsToOrder={false} />);
  const field = screen.getByRole('combobox');
  await userEvent.type(field, '없음');
  await screen.findByText('검색 결과 없음');
  expect(screen.queryByText('Enter 검색 결과')).toBeNull();
  await userEvent.keyboard(
    '{Enter}{Alt>}{Enter}{/Alt}{Control>}{Enter}{/Control}',
  );
  expect(screen.getByText('검색 결과 없음')).toBeDefined();
  expect(document.activeElement).toBe(field);
  expect(showSong).not.toHaveBeenCalled();
  expect(renderHook(() => useShownSearch('show')).result.current).toBeNull();
});

it('clears the query before returning to the selected order row', async () => {
  render(
    <div role="listbox" aria-label="예배 순서">
      <button role="option" aria-selected>
        Chosen row
      </button>
    </div>,
  );
  const {mount} = setup();
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  await userEvent.keyboard('{Escape}');
  expect(field).toHaveProperty('value', '');
  expect(
    screen.queryByRole('listbox', {name: '곡 및 악보 검색 결과'}),
  ).toBeNull();
  expect(document.activeElement).toBe(field);
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(screen.getByText('Chosen row'));
});

it('keeps the pointed song when a refresh reorders the results', async () => {
  const {api, search, mount} = setup();
  let changed = (): void => undefined;
  vi.spyOn(api.songs, 'subscribe').mockImplementation(listener => {
    changed = () => listener({songId, document: null});
    return () => undefined;
  });
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  await userEvent.keyboard('{ArrowDown}');
  const pointed = screen.getByRole('option', {name: /새벽빛/}).id;
  search.mockResolvedValueOnce({
    query: '새벽',
    matches: [...matches].reverse(),
  });
  act(() => changed());
  await waitFor(() =>
    expect(screen.getAllByRole('option')[0]?.textContent).toContain('아침길'),
  );
  expect(field.getAttribute('aria-activedescendant')).toBe(pointed);
  search.mockResolvedValueOnce({query: '새벽', matches: matches.slice(1)});
  act(() => changed());
  await waitFor(() =>
    expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull(),
  );
  expect(field.getAttribute('aria-activedescendant')).toBeNull();
});

it('reopens the results with Down after an outside pointer closed them', async () => {
  const {mount} = setup();
  render(<button type="button">밖</button>);
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  fireEvent.pointerDown(screen.getByRole('button', {name: '밖'}));
  expect(
    screen.queryByRole('listbox', {name: '곡 및 악보 검색 결과'}),
  ).toBeNull();
  await userEvent.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('listbox', {name: '곡 및 악보 검색 결과'}),
  ).toBeDefined();
  await userEvent.keyboard('{ArrowUp}');
  expect(field.getAttribute('aria-activedescendant')).toBe(
    screen.getByRole('option', {name: /아침길/}).id,
  );
});

it('reports a result read that outlasts the lookup timeout', async () => {
  const {showSong, report, mount} = setup();
  showSong.mockImplementationOnce(() => new Promise(() => undefined));
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  await userEvent.type(field, '새벽');
  const option = await screen.findByRole('option', {name: /새벽빛/});
  vi.useFakeTimers();
  try {
    fireEvent.click(option);
    await act(() => vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS));
  } finally {
    vi.useRealTimers();
  }
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({
      title: '곡을 불러올 수 없습니다.',
      meta: ['새벽빛'],
    }),
  );
  expect(useShow.getState().librarySong).toBeNull();
});

it.each(['source-change', 'unmount'] as const)(
  'ignores a pending source read after %s',
  async action => {
    const {showSong, mount} = setup();
    let finish: (value: ShowLibrarySong) => void = () => undefined;
    showSong.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const {unmount} = mount();
    await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '새벽');
    await userEvent.click(await screen.findByRole('option', {name: /새벽빛/}));
    if (action === 'source-change') {
      act(() => openItem('song-morning'));
    } else {
      unmount();
    }
    finish(projected);
    await waitFor(() => expect(showSong).toHaveResolved());
    expect(useShow.getState().librarySong).toBeNull();
  },
);

it.each([
  {failure: 'missing', title: '곡을 찾을 수 없습니다.'},
  {failure: 'rejected', title: '곡을 불러올 수 없습니다.'},
])(
  'reports a $failure source through its problem handler',
  async ({failure, title}) => {
    const {showSong, mount, report} = setup();
    if (failure === 'missing') {
      showSong.mockResolvedValueOnce(null);
    } else {
      showSong.mockRejectedValueOnce(new Error('Invented source read failure'));
    }
    mount();
    await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '새벽');
    await userEvent.click(await screen.findByRole('option', {name: /새벽빛/}));
    await waitFor(() => expect(report).toHaveBeenCalledOnce());
    expect(report.mock.lastCall?.[0]).toMatchObject({title});
    expect(useShow.getState().librarySong).toBeNull();
  },
);

it('shows a search failure as an error state and reports its cause', async () => {
  const {search, report, mount} = setup();
  search.mockRejectedValue(new Error('Invented index read failure'));
  mount();
  fireEvent.change(screen.getByRole('combobox', {name: '검색'}), {
    target: {value: '새벽'},
  });
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('검색 실패'),
  );
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({title: '검색 실패'}),
  );
  expect(screen.queryByText('검색 결과 없음')).toBeNull();
});

it('releases the search feed and ignores an old callback after unmount', async () => {
  const {api, search, mount} = setup();
  const stop = vi.fn();
  let changed = (): void => undefined;
  vi.spyOn(api.songs, 'subscribe').mockImplementation(listener => {
    changed = () => listener({songId, document: null});
    return stop;
  });
  const {unmount} = mount();
  fireEvent.change(screen.getByRole('combobox', {name: '검색'}), {
    target: {value: '새벽'},
  });
  await screen.findByRole('option', {name: /새벽빛/});
  unmount();
  expect(stop).toHaveBeenCalledOnce();
  changed();
  expect(search).toHaveBeenCalledTimes(1);
});

describe('ToolbarSearch focus requests', () => {
  it('focuses and selects the field when asked, and says so', () => {
    const {send} = setup();
    const onSearchFocused = vi.fn();
    const view = render(
      <ToolbarSearch enabled addsToOrder onSearchFocused={onSearchFocused} />,
    );
    const field = screen.getByRole('combobox', {name: '검색'});
    fireEvent.change(field, {target: {value: 'Invented'}});

    view.rerender(
      <ToolbarSearch
        enabled
        addsToOrder
        focusSearch
        onSearchFocused={onSearchFocused}
      />,
    );

    expect(document.activeElement).toBe(field);
    expect(field).toHaveProperty('selectionStart', 0);
    expect(field).toHaveProperty('selectionEnd', 8);
    expect(onSearchFocused).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('nextPointed', () => {
  it.each([
    {current: -1, key: 'ArrowDown', expected: 0},
    {current: 0, key: 'ArrowDown', expected: 1},
    {current: 2, key: 'ArrowDown', expected: 2},
    {current: -1, key: 'ArrowUp', expected: 2},
    {current: 2, key: 'ArrowUp', expected: 1},
    {current: 0, key: 'ArrowUp', expected: 0},
  ] as const)(
    'moves $key from $current to $expected among three results',
    ({current, key, expected}) => {
      expect(nextPointed(current, key, 3)).toBe(expected);
    },
  );
});

it('closes the results on an outside pointer without opening or sending anything', async () => {
  const {showSong, send, mount} = setup();
  render(<button type="button">밖</button>);
  mount();
  await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '새벽');
  await screen.findByRole('option', {name: /새벽빛/});
  fireEvent.pointerDown(screen.getByRole('button', {name: '밖'}));
  expect(
    screen.queryByRole('listbox', {name: '곡 및 악보 검색 결과'}),
  ).toBeNull();
  expect(showSong).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('searches again when a song changes while the query stays', async () => {
  const {api, search, mount} = setup();
  let changed = (): void => undefined;
  vi.spyOn(api.songs, 'subscribe').mockImplementation(listener => {
    changed = () => listener({songId, document: null});
    return () => undefined;
  });
  mount();
  fireEvent.change(screen.getByRole('combobox', {name: '검색'}), {
    target: {value: '새벽'},
  });
  await screen.findByRole('option', {name: /새벽빛/});
  search.mockResolvedValueOnce({query: '새벽', matches: matches.slice(1)});
  act(() => changed());
  await waitFor(() =>
    expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull(),
  );
  expect(search).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('option', {name: /아침길/})).toBeDefined();
});

it('cannot choose a stale match while a changed song is being searched', async () => {
  const {api, search, showSong, mount} = setup();
  let changed = (): void => undefined;
  vi.spyOn(api.songs, 'subscribe').mockImplementation(listener => {
    changed = () => listener({songId, document: null});
    return () => undefined;
  });
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  fireEvent.change(field, {target: {value: '새벽'}});
  await screen.findByRole('option', {name: /새벽빛/});
  let finish: ((result: LibrarySearchResult) => void) | undefined;
  search.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  act(() => changed());
  await waitFor(() => expect(finish).toBeDefined());
  expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull();
  expect(screen.getByRole('status').textContent).toBe('검색 중');
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter'});
  expect(showSong).not.toHaveBeenCalled();
  await act(async () => finish?.({query: '새벽', matches: matches.slice(1)}));
  // NOTE(0913vision): Enter with no result chosen shows the full results.
  expect(renderHook(() => useShownSearch('show')).result.current?.query).toBe(
    '새벽',
  );
  act(() => closeSearchResults());
});

it('keeps the last list while new text is searched and ignores a late reply', async () => {
  const {search, mount} = setup();
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  fireEvent.change(field, {target: {value: '새벽'}});
  await screen.findByRole('option', {name: /새벽빛/});
  let finishFirst: ((result: LibrarySearchResult) => void) | undefined;
  let finishSecond: ((result: LibrarySearchResult) => void) | undefined;
  search
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishFirst = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishSecond = resolve;
        }),
    );
  fireEvent.change(field, {target: {value: '다른'}});
  await waitFor(() => expect(finishFirst).toBeDefined());
  fireEvent.change(field, {target: {value: '새벽'}});
  await waitFor(() => expect(finishSecond).toBeDefined());
  expect(screen.getByRole('option', {name: /새벽빛/})).toBeDefined();
  expect(screen.queryByRole('status')).toBeNull();
  await act(async () =>
    finishSecond?.({query: '새벽', matches: matches.slice(1)}),
  );
  await act(async () => finishFirst?.({query: '다른', matches}));
  expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull();
  expect(screen.getByRole('option', {name: /아침길/})).toBeDefined();
});

it('does not open a song from the last list with Alt Enter while new text is searched', async () => {
  const {search, showSong, mount} = setup();
  mount();
  const field = screen.getByRole('combobox', {name: '검색'});
  fireEvent.change(field, {target: {value: '새벽'}});
  await screen.findByRole('option', {name: /새벽빛/});
  let finish: ((result: LibrarySearchResult) => void) | undefined;
  search.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  fireEvent.change(field, {target: {value: '다른'}});
  await waitFor(() => expect(finish).toBeDefined());
  expect(screen.getByRole('option', {name: /새벽빛/})).toBeDefined();
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', altKey: true});
  expect(showSong).not.toHaveBeenCalled();
  await act(async () => finish?.({query: '다른', matches: matches.slice(1)}));
  expect(screen.queryByRole('option', {name: /새벽빛/})).toBeNull();
});

describe('Enter with no result chosen', () => {
  afterEach(() => {
    act(() => closeSearchResults());
  });

  it('shows all results in the center column, each with the line it was found by, and opens one', async () => {
    const {mount, search} = setup();
    search.mockImplementation(async ({query}) => ({
      query,
      matches: matches.map(match =>
        match.songId === songId
          ? {...match, hymn: {hymnal: 'unified', number: 91}}
          : match,
      ),
    }));
    mount();
    await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '창작');
    await screen.findByRole('option', {name: /아침길/});
    expect(screen.getByRole('option', {name: /새벽빛 91장/})).toBeDefined();

    await userEvent.keyboard('{Enter}');

    const shown = renderHook(() => useShownSearch('show')).result.current;
    expect(shown?.query).toBe('창작');
    if (shown === null) throw new Error('No results shown');
    render(<SearchResultsPanel shown={shown} onProblem={vi.fn()} />);
    const results = await screen.findByRole('listbox', {name: '검색 결과'});
    await waitFor(() =>
      expect(within(results).getAllByRole('option')).toHaveLength(2),
    );
    expect(search).toHaveBeenLastCalledWith({
      query: '창작',
      limit: LIBRARY_SEARCH_LIMITS.max,
      includeScores: true,
    });
    const lyricRow = within(results).getByRole('option', {name: /아침길/});
    expect(lyricRow.textContent).toContain('창작한 후렴 줄');
    expect(lyricRow.querySelector('mark')?.textContent).toBe('창작');
    expect(lyricRow.textContent).not.toContain('91장');
    const titleRow = within(results).getByRole('option', {name: /새벽빛 91장/});
    expect(titleRow.textContent).not.toContain('제목');

    results.focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() =>
      expect(useShow.getState().openItemId).toBe(librarySourceId(songId)),
    );
    expect(renderHook(() => useShownSearch('show')).result.current).toBeNull();
  });

  it('opens the first result at once with Alt Enter', async () => {
    const {mount, showSong} = setup();
    mount();
    await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '새벽');
    await screen.findByRole('option', {name: /새벽빛/});

    await userEvent.keyboard('{Alt>}{Enter}{/Alt}');

    await waitFor(() => expect(showSong).toHaveBeenCalledWith({songId}));
    expect(renderHook(() => useShownSearch('show')).result.current).toBeNull();
  });

  it('closes the results with Escape', async () => {
    setup();
    act(() =>
      showSearchResults({
        query: '새벽',
        tab: 'show',
        open: vi.fn(),
        addsToOrder: false,
      }),
    );
    const shown = renderHook(() => useShownSearch('show')).result.current;
    if (shown === null) throw new Error('No results shown');
    render(<SearchResultsPanel shown={shown} onProblem={vi.fn()} />);
    const results = await screen.findByRole('listbox', {name: '검색 결과'});
    results.focus();

    await userEvent.keyboard('{Escape}');

    expect(renderHook(() => useShownSearch('show')).result.current).toBeNull();
  });
});

it.each(['show', 'prep'] as const)(
  'opens the verse in %s without sending output',
  async tab => {
    const {api, send} = setup();
    const get = api.settings.get;
    vi.spyOn(api.settings, 'get').mockImplementation(request =>
      request.name === 'bible'
        ? Promise.resolve(
            settingsDocument('bible', {
              translations: [DEFAULT_BIBLE],
              recents: [],
            }),
          )
        : get(request),
    );
    vi.spyOn(api.bible, 'lookup').mockImplementation(request =>
      formLookupReply(request),
    );
    vi.spyOn(api.bible, 'search').mockImplementation(async request => ({
      ...request,
      count: 1,
      hits: [
        {ref: '요한복음 1:1', text: 'Invented book 43, chapter 1, verse 1'},
      ],
    }));
    render(
      <ToolbarSearch
        enabled
        tab={tab}
        addsToOrder={tab === 'prep'}
        onOpenPrepSong={tab === 'prep' ? vi.fn() : undefined}
      />,
    );
    const field = screen.getByRole('combobox', {name: '검색'});
    fireEvent.change(field, {target: {value: 'Invented'}});
    await screen.findByText('말씀 1');
    const verse = screen.getByRole('option', {name: /요한복음/});
    expect(verse.querySelector('mark')?.textContent).toBe('Invented');
    if (tab === 'show') {
      fireEvent.keyDown(field, {code: 'ArrowUp', key: 'ArrowUp'});
      fireEvent.keyDown(field, {code: 'Enter', key: 'Enter'});
      await waitFor(() => {
        const state = useShow.getState();
        expect(bibleSourceFor(state, state.openItemId)?.quickKeyboardRef).toBe(
          '요한복음 1:1',
        );
      });
    } else {
      fireEvent.click(verse);
      const end = await screen.findByRole('textbox', {name: '끝절'});
      await waitFor(() => expect(document.activeElement).toBe(end));
    }
    expect(send).not.toHaveBeenCalled();
  },
);

it('preloads on focus and shows the busy row inside the list after 300 ms of typing', async () => {
  const {api, mount, search: songs} = setup();
  songs.mockImplementation(async ({query}) => ({query, matches: []}));
  const finish = new Map<string, () => void>();
  const search = vi
    .spyOn(api.bible, 'search')
    .mockImplementation(async request => {
      if (request.warm) return {...request, count: 0, hits: []};
      return new Promise(resolve => {
        finish.set(request.input, () =>
          resolve({...request, count: 0, hits: []}),
        );
      });
    });
  vi.useFakeTimers();
  try {
    mount();
    const field = screen.getByRole('combobox', {name: '검색'});
    fireEvent.focus(field);
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({input: '', warm: true}),
    );
    fireEvent.change(field, {target: {value: '본문'}});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.queryByText('검색 결과 없음')).toBeNull();
    fireEvent.change(field, {target: {value: '본문 검색'}});
    await act(async () => finish.get('본문')?.());
    expect(screen.queryByText('검색 결과 없음')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    const list = screen.getByRole('listbox', {name: '곡 및 악보 검색 결과'});
    expect(within(list).getByRole('status').textContent).toBe('검색 중');
    await act(async () => finish.get('본문 검색')?.());
    expect(within(list).getByRole('status').textContent).toBe('검색 결과 없음');
  } finally {
    vi.useRealTimers();
  }
});

it.each(['list', 'panel'])(
  'groups scores between songs and verses in the %s',
  async surface => {
    const {mount, search, api, showSong} = setup();
    const source = matches[1];
    if (!source) throw new Error('Missing fixture');
    const score = {
      ...source,
      score: true as const,
      hymn: {hymnal: 'new' as const, number: 305},
    };
    search.mockImplementation(async ({query}) => ({
      query,
      matches: [...matches.slice(0, 1), score],
    }));
    vi.spyOn(api.bible, 'search').mockImplementation(async request => ({
      ...request,
      count: 1,
      hits: [{ref: '요한복음 1:1', text: 'Invented verse'}],
    }));
    mount();
    const field = screen.getByRole('combobox', {name: '검색'});
    await userEvent.type(field, 'Invented');
    await screen.findByText('말씀 1');
    if (surface === 'panel') {
      await userEvent.keyboard('{Enter}');
      const shown = renderHook(() => useShownSearch('show')).result.current;
      if (!shown) throw new Error('No results shown');
      render(<SearchResultsPanel shown={shown} onProblem={vi.fn()} />);
    }
    const list = screen.getByRole('listbox', {
      name: surface === 'panel' ? '검색 결과' : '곡 및 악보 검색 결과',
    });
    await within(list).findByText('악보 1');
    await within(list).findByText('말씀 1');
    expect(list.textContent).toMatch(
      /새벽빛.*악보 1.*아침길 305장.*말씀 1.*요한복음/,
    );
    if (surface === 'panel') list.focus();
    await userEvent.keyboard(
      surface === 'panel'
        ? '{ArrowDown}{Enter}'
        : '{ArrowDown}{ArrowDown}{Enter}',
    );
    await waitFor(() =>
      expect(showSong).toHaveBeenCalledWith({songId: score.songId}),
    );
  },
);

it.each([true, false])(
  'opens the first available kind with Alt Enter (song: %s)',
  async hasSong => {
    const {mount, search, showSong} = setup();
    const source = matches[1];
    if (!source) throw new Error('Missing fixture');
    const score = {...source, score: true as const};
    search.mockImplementation(async ({query}) => ({
      query,
      matches: [...matches.slice(0, hasSong ? 1 : 0), score],
    }));
    mount();
    await userEvent.type(screen.getByRole('combobox', {name: '검색'}), '아침');
    await screen.findByText('악보 1');
    await userEvent.keyboard('{Alt>}{Enter}{/Alt}');
    await waitFor(() =>
      expect(showSong).toHaveBeenCalledWith({
        songId: hasSong ? songId : score.songId,
      }),
    );
  },
);

it.each([true, false])(
  'adds the score with Ctrl Enter (pointed: %s)',
  async pointed => {
    const {service, second} = setupAdding();
    if (!window.llp) throw new Error('Missing API');
    const score = {
      songId: second.song.id,
      title: second.song.title,
      score: true as const,
      slideCount: 1,
      match: {kind: 'title' as const},
    };
    vi.spyOn(window.llp.library, 'search').mockImplementation(
      async ({query}) => ({
        query,
        matches: [...matches.slice(0, pointed ? 1 : 0), score],
      }),
    );
    const field = screen.getByRole('combobox', {name: '검색'});
    await userEvent.type(field, '노래');
    await screen.findByText('악보 1');
    if (pointed) await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    fireEvent.keyDown(field, {key: 'Enter', code: 'Enter', ctrlKey: true});
    await waitFor(() =>
      expect(service().service.order[2]).toMatchObject({song: second.song.id}),
    );
  },
);
