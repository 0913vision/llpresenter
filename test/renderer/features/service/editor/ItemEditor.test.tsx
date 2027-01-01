import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {JSX} from 'react';
import {beforeEach, expect, it, onTestFinished, vi} from 'vitest';
import {createSongId, translationIdSchema} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import {SONG_SCHEMA_VERSION} from '@core/schema/songs/song';
import {openedLiturgy} from '@core/slides/items';
import {defaultSlideTransitions} from '@core/schema/app/preferences';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {
  installPassageSplitter,
  PassageSplitter,
} from '@renderer/features/bible/passageSplitter';
import {useUndoReveal} from '@renderer/app/shell/workspace/useUndoReveal';
import {closePrepEditor} from '@renderer/session/prepTarget';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {useItemEditor} from '@renderer/features/service/editor/useItemEditor';
import {seedSlideSurfaceView} from '@renderer/features/slides/rows/SlideSurfaceView';
import {useThemes} from '@renderer/platform/documents/themes';
import {MISSING_SONG_TIP} from '@renderer/platform/problemReasons';
import type {ButtonProps} from '@renderer/ui/buttons/Button';
import type {SongDocument} from '@core/schema/services/contentDocuments';
import {formLookupReply} from '@fixtures/core/bibleReplies';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {themes, themeScreens} from '@fixtures/core/themeOutput';
import {
  itemId,
  openServiceFixture,
} from '@fixtures/renderer/session/openServiceFixture';
import * as v from 'valibot';

const ITEM = itemId(1);
const SAMPLE = v.parse(translationIdSchema, 'sample');
const report = vi.fn();
const back = vi.fn();
const making = {themes: themes(), transitions: defaultSlideTransitions};

const showInLibrary = vi.fn();

const mockButtonRender = vi.fn<(props: ButtonProps) => void>();
vi.mock('@renderer/ui/buttons/Button', async importOriginal => {
  const original =
    await importOriginal<typeof import('@renderer/ui/buttons/Button')>();
  return {
    ...original,
    Button: (props: ButtonProps) => {
      mockButtonRender(props);
      return <original.Button {...props} />;
    },
  };
});

function Harness(): JSX.Element {
  const editor = useItemEditor({
    itemId: ITEM,
    report,
    onBack: back,
    onShowInLibrary: showInLibrary,
  });
  return (
    <>
      {editor?.editor}
      {editor?.inspector}
    </>
  );
}

function open(item: ServiceItem) {
  const service = openServiceFixture([item], {
    api: {bible: {lookup: formLookupReply}},
  });
  const slides = () => {
    const current = service.item(ITEM);
    return current !== undefined && 'slides' in current ? current.slides : [];
  };
  render(<Harness />);
  return {...service, slides};
}

/** Measures every character as 40 wide. */
const canvas = {
  font: '',
  measureText: (text: string) => ({width: Array.from(text).length * 40}),
};

beforeEach(() => {
  report.mockReset();
  back.mockReset();
  useThemes.setState({themes: themes(), screens: themeScreens});
  seedSlideSurfaceView({layout: {normal: {editorSlideView: 'list'}}});
});

it('keeps slide commands focused through undo and redo of a duplicate', async () => {
  const {slides} = open({
    id: ITEM,
    kind: 'notice',
    name: 'Notice',
    slides: [slideOf(1, 'notice', {texts: {}})],
  });
  const surface = screen.getByRole('group', {name: '슬라이드 편집 명령'});
  const user = userEvent.setup();
  surface.focus();
  for (const [key, count] of [
    ['d', 2],
    ['z', 1],
    ['y', 2],
  ] as const) {
    await user.keyboard(`{Control>}${key}{/Control}`);
    await waitFor(() => {
      expect(slides()).toHaveLength(count);
      expect(document.activeElement).toBe(surface);
    });
  }
});

it.each(['grid', 'list'] as const)(
  'keeps the third creed slide selected after duplicate and undo in the %s',
  async editorSlideView => {
    seedSlideSurfaceView({layout: {normal: {editorSlideView}}});
    const creed = openedLiturgy(making, 'creed');
    const {slides} = open({...creed, id: ITEM});
    renderHook(() => useUndoReveal(undefined, 'prep'));
    onTestFinished(closePrepEditor);
    const user = userEvent.setup();
    const original = slides();
    expect(original).toHaveLength(6);
    const third = document.querySelector<HTMLElement>('[data-slide-index="2"]');
    if (third === null) throw new Error('Missing third slide');
    await user.click(third);
    await user.keyboard('{Control>}d{/Control}');
    await waitFor(() => {
      expect(slides()).toHaveLength(7);
      expect(
        document
          .querySelector('[data-slide-index="3"]')
          ?.getAttribute('aria-selected'),
      ).toBe('true');
    });
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => {
      expect(undoTimeline.get().busy).toBe(false);
      expect(slides()).toEqual(original);
      expect(
        document.querySelector('[data-song-slide][aria-selected="true"]'),
      ).toBe(third);
      expect(third.getAttribute('data-focused')).toBe('true');
    });
    await user.keyboard('{Delete}');
    await waitFor(() =>
      expect(slides()).toEqual(original.filter((_, index) => index !== 2)),
    );
    expect(slides()[0]).toEqual(original[0]);
  },
);

it('saves what is typed into a slide of the item', async () => {
  const {slides} = open({
    id: ITEM,
    kind: 'notice',
    name: '광고',
    slides: [slideOf(1, 'notice', {texts: {제목: '모임', 내용: '주일 오후'}})],
  });
  const title = screen.getAllByRole('textbox', {name: '제목'})[0];
  if (title === undefined) throw new Error('Missing field');
  await userEvent.type(title, ' 안내');
  await waitFor(() => expect(slides()[0]?.texts['제목']).toBe('모임 안내'));
});

it('leaves a one-row box on Shift+Enter as on Enter, typing no space into it', async () => {
  const {slides} = open({
    id: ITEM,
    kind: 'notice',
    name: '광고',
    slides: [slideOf(1, 'notice', {texts: {제목: '모임', 내용: '주일 오후'}})],
  });
  const title = screen.getAllByRole('textbox', {name: '제목'})[0];
  if (title === undefined) throw new Error('Missing field');
  await userEvent.type(title, ' 안내{Shift>}{Enter}{/Shift}');
  await waitFor(() => expect(slides()[0]?.texts['제목']).toBe('모임 안내'));
  expect(document.activeElement).not.toBe(title);
});

it('renames an item of its own name, and not a song', async () => {
  const {item} = open({
    id: ITEM,
    kind: 'blank',
    name: '빈 슬라이드',
    slides: [],
  });
  const name = screen.getByRole('textbox', {name: '이름'});
  fireEvent.change(name, {target: {value: '입장'}});
  fireEvent.blur(name);
  await waitFor(() => expect(item(ITEM)?.name).toBe('입장'));
});

it('has the name of a song only to read', () => {
  open({
    id: ITEM,
    kind: 'song',
    name: '새 노래',
    slides: [lyricsSlide(1, '가사')],
  });
  expect(
    screen.getByRole<HTMLInputElement>('textbox', {name: '이름'}).readOnly,
  ).toBe(true);
  expect(screen.getByRole('button', {name: '라이브러리에 저장…'})).toBeTruthy();
});

it('keeps both library buttons enabled throughout a slide edit until the song goes missing', async () => {
  const song = createSongId('00000000-0000-4000-8000-000000000301');
  const document: SongDocument = {
    song: {
      format: 'llsong',
      schemaVersion: SONG_SCHEMA_VERSION,
      id: song,
      title: '새 노래',
      slides: [lyricsSlide(1, '가사')],
    },
    revision: 1,
    access: 'editable',
  };
  const refresh = Promise.withResolvers<SongDocument>();
  const get = vi
    .fn()
    .mockResolvedValueOnce(document)
    .mockReturnValueOnce(refresh.promise)
    .mockResolvedValue(null);
  const service = openServiceFixture(
    [
      {
        id: ITEM,
        kind: 'song',
        name: '새 노래',
        song,
        slides: document.song.slides,
      },
    ],
    {api: {songs: {get}}},
  );
  const labels = ['라이브러리에 저장…', '라이브러리에서 보기'];
  const renders = (label: string) =>
    mockButtonRender.mock.calls
      .map(([props]) => props)
      .filter(props => props.children === label);
  const expectButtons = (disabled: boolean, title?: string) => {
    for (const label of labels) {
      expect(renders(label).at(-1)).toMatchObject({disabled, title});
    }
  };
  mockButtonRender.mockClear();
  render(<Harness />);
  expectButtons(true, '불러오는 중');
  await waitFor(() => expectButtons(false));
  mockButtonRender.mockClear();
  const lyrics = screen.getAllByRole('textbox', {name: '가사'})[0];
  if (!lyrics) throw new Error('Missing lyrics field');
  await userEvent.type(lyrics, '요');
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expectButtons(false);
  await act(async () => {
    refresh.resolve(document);
    await refresh.promise;
  });
  for (const label of labels) {
    for (const props of renders(label)) {
      expect(props).toMatchObject({disabled: false, title: undefined});
    }
  }
  act(() => service.replace({name: '새 순서'}));
  await waitFor(() => expectButtons(true, MISSING_SONG_TIP));
});

it('opens the song of a song item in 라이브러리 from 준비', async () => {
  const song = createSongId('00000000-0000-4000-8000-000000000301');
  openServiceFixture(
    [
      {
        id: ITEM,
        kind: 'song',
        name: '새 노래',
        song,
        slides: [lyricsSlide(1, '가사')],
      },
    ],
    {
      api: {
        songs: {
          get: () =>
            Promise.resolve({
              song: {
                format: 'llsong',
                schemaVersion: SONG_SCHEMA_VERSION,
                id: song,
                title: '새 노래',
                slides: [lyricsSlide(1, '가사')],
              },
              revision: 1,
              access: 'editable',
            }),
        },
      },
    },
  );
  render(<Harness />);
  const button = screen.getByRole('button', {name: '라이브러리에서 보기'});
  await waitFor(() =>
    expect(button.getAttribute('aria-disabled')).not.toBe('true'),
  );
  await userEvent.click(button);
  expect(showInLibrary).toHaveBeenCalledExactlyOnceWith(song);
});

it('adds the title of an item at its start, once', async () => {
  const {slides} = open({
    id: ITEM,
    kind: 'blank',
    name: '찬양',
    slides: [slideOf(1, 'blank')],
  });
  await userEvent.click(screen.getByRole('button', {name: '타이틀'}));
  await waitFor(() => expect(slides()).toHaveLength(2));
  expect(slides()[0]?.theme).toBe(BUILT_IN_THEME_IDS.title);
  expect(slides()[0]?.texts['제목']).toBe('찬양');
  expect(screen.queryByRole('button', {name: '타이틀'})).toBeNull();
});

it('changes the version of a creed and keeps its title', async () => {
  const creed = {...openedLiturgy(making, 'creed'), id: ITEM};
  const {item, slides} = open(creed);
  const before = slides().length;
  const opening = slides()[0];
  await userEvent.click(screen.getByRole('button', {name: '예식문 버전'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: '옛 번역'}));
  await waitFor(() => expect(item(ITEM)).toMatchObject({translation: 'old'}));
  expect(slides()[0]).toEqual(opening);
  expect(slides().length).toBeGreaterThan(1);
  expect(before).toBeGreaterThan(1);
});

it('changes the passage of an item, cut to fit', async () => {
  onTestFinished(
    installPassageSplitter(
      new PassageSplitter({themes: themes(), saved: undefined, canvas}),
    ),
  );
  const {item, slides} = open({
    id: ITEM,
    kind: 'bible',
    name: '요한복음 3:16',
    passage: {
      translation: SAMPLE,
      ref: '요한복음 3:16',
      verseNumbers: true,
      translationName: false,
    },
    slides: [
      slideOf(1, 'scripture', {
        texts: {본문: '고친 글'},
        verse: {translation: SAMPLE, book: 43, chapter: 3, verse: 16},
      }),
    ],
  });
  await userEvent.click(screen.getByRole('button', {name: '본문 변경…'}));
  const dialog = within(screen.getByRole('dialog', {name: '성경 구절'}));
  const end = dialog.getByRole('textbox', {name: '끝절'});
  fireEvent.change(end, {target: {value: '18'}});
  fireEvent.keyDown(end, {key: 'Enter', code: 'Enter'});
  await waitFor(() =>
    expect(item(ITEM)).toMatchObject({
      name: '요한복음 3:16~18',
      passage: {ref: '요한복음 3:16-18'},
    }),
  );
  expect(new Set(slides().map(slide => slide.verse?.verse))).toEqual(
    new Set([16, 17, 18]),
  );
  expect(slides()[0]?.texts['본문']).toContain('고친 글');
});

it('keeps an added copy of a verse when replacing the sermon passage', async () => {
  onTestFinished(
    installPassageSplitter(
      new PassageSplitter({themes: themes(), saved: undefined, canvas}),
    ),
  );
  const verse = {translation: SAMPLE, book: 43, chapter: 3, verse: 16};
  const own = slideOf(1, 'scripture', {
    verse,
    texts: {본문: 'Invented book 43, chapter 3, verse 16'},
  });
  const added = slideOf(2, 'scripture', {
    verse,
    texts: {본문: '고친 글', 주소: '요한복음 3:16'},
  });
  const {item, slides} = open({
    id: ITEM,
    kind: 'sermon',
    name: '설교',
    passage: {
      translation: SAMPLE,
      ref: '요한복음 3:16',
      verseNumbers: false,
      translationName: false,
    },
    slides: [own, added],
  });
  await userEvent.click(screen.getByRole('button', {name: '본문 변경…'}));
  const dialog = within(screen.getByRole('dialog', {name: '성경 구절'}));
  const start = dialog.getByRole('textbox', {name: '시작절'});
  const end = dialog.getByRole('textbox', {name: '끝절'});
  fireEvent.change(start, {target: {value: '17'}});
  fireEvent.change(end, {target: {value: '18'}});
  fireEvent.keyDown(end, {key: 'Enter', code: 'Enter'});
  await waitFor(() =>
    expect(item(ITEM)).toMatchObject({passage: {ref: '요한복음 3:17-18'}}),
  );
  expect(slides().filter(slide => slide.verse?.verse === 16)).toEqual([added]);
  expect(new Set(slides().map(slide => slide.verse?.verse))).toEqual(
    new Set([17, 18, 16]),
  );
});

it.each(['취소', '남기기', '삭제'])(
  'handles %s before replacing a passage with edited slides',
  async answer => {
    onTestFinished(
      installPassageSplitter(
        new PassageSplitter({themes: themes(), saved: undefined, canvas}),
      ),
    );
    const edited = slideOf(1, 'scripture', {
      texts: {본문: '고친 글'},
      verse: {translation: SAMPLE, book: 43, chapter: 3, verse: 16},
    });
    const original = [
      edited,
      slideOf(2, 'scripture', {
        verse: {translation: SAMPLE, book: 43, chapter: 3, verse: 16},
        texts: {본문: '다른 글'},
      }),
    ];
    const {item, slides} = open({
      id: ITEM,
      kind: 'sermon',
      name: '설교',
      passage: {
        translation: SAMPLE,
        ref: '요한복음 3:16',
        verseNumbers: false,
        translationName: false,
      },
      slides: original,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', {name: '본문 변경…'}));
    const dialog = within(screen.getByRole('dialog', {name: '성경 구절'}));
    const start = dialog.getByRole('textbox', {name: '시작절'});
    const end = dialog.getByRole('textbox', {name: '끝절'});
    fireEvent.change(start, {target: {value: '17'}});
    fireEvent.change(end, {target: {value: '18'}});
    fireEvent.keyDown(end, {key: 'Enter', code: 'Enter'});
    const alert = await screen.findByRole('alertdialog', {
      name: '직접 고친 슬라이드 2장을 삭제하시겠습니까?',
    });
    expect(
      within(alert).queryByText('본문을 바꾸면 함께 지워집니다.'),
    ).toBeNull();
    expect(slides()).toEqual(original);
    await user.click(within(alert).getByRole('button', {name: answer}));
    if (answer === '취소') {
      expect(screen.getByRole('dialog', {name: '성경 구절'})).toBeTruthy();
      expect(slides()).toEqual(original);
      return;
    }
    await waitFor(() =>
      expect(item(ITEM)).toMatchObject({passage: {ref: '요한복음 3:17-18'}}),
    );
    expect(
      slides()
        .filter(slide => slide.verse === undefined)
        .map(slide => slide.id),
    ).toEqual(answer === '남기기' ? original.map(slide => slide.id) : []);
    screen.getByRole('group', {name: '슬라이드 편집 명령'}).focus();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(slides()).toEqual(original));
    expect(item(ITEM)).toMatchObject({passage: {ref: '요한복음 3:16'}});
  },
);

it('says why a verse that was changed by hand cannot be cut', async () => {
  open({
    id: ITEM,
    kind: 'bible',
    name: '요한복음 3:16',
    passage: {
      translation: SAMPLE,
      ref: '요한복음 3:16',
      verseNumbers: false,
      translationName: false,
    },
    slides: [
      slideOf(1, 'scripture', {
        texts: {본문: '고친 글'},
        verse: {translation: SAMPLE, book: 43, chapter: 3, verse: 16},
      }),
    ],
  });
  const split = screen.getByRole('button', {name: '절 나누기'});
  expect(split.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(split);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens the current cuts with Ctrl T outside a text field', async () => {
  onTestFinished(
    installPassageSplitter(
      new PassageSplitter({themes: themes(), saved: undefined, canvas}),
    ),
  );
  open({
    id: ITEM,
    kind: 'bible',
    name: '요한복음 3:16',
    passage: {
      translation: SAMPLE,
      ref: '요한복음 3:16',
      verseNumbers: false,
      translationName: false,
    },
    slides: [
      slideOf(1, 'scripture', {
        texts: {본문: 'Invented book 43, chapter 3, verse 16'},
        verse: {translation: SAMPLE, book: 43, chapter: 3, verse: 16},
      }),
    ],
  });
  const split = await screen.findByRole('button', {name: '절 나누기'});
  await waitFor(() =>
    expect(split.getAttribute('aria-disabled')).not.toBe('true'),
  );

  const field = screen.getByRole('textbox', {name: '이름'});
  field.focus();
  expect(fireEvent.keyDown(field, {code: 'KeyT', ctrlKey: true})).toBe(true);
  expect(screen.queryByRole('dialog', {name: '절 나누기'})).toBeNull();

  field.blur();
  fireEvent.keyDown(document.body, {code: 'KeyT', ctrlKey: true});
  expect(await screen.findByRole('dialog', {name: '절 나누기'})).toBeDefined();
});

it('goes back to the service with its button', async () => {
  open({id: ITEM, kind: 'blank', name: '빈 슬라이드', slides: []});
  await userEvent.click(screen.getByRole('button', {name: '‹ 주일 예배'}));
  expect(back).toHaveBeenCalledOnce();
});
