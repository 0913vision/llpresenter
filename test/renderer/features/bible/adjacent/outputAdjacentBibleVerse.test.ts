import {act, waitFor} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {connectVerseNotices} from '@renderer/features/bible/adjacent/verseLookup';
import {LOOKUP_TIMEOUT_MS} from '@renderer/session/lookupTimeout';
import {
  addNotice,
  removeNotice,
  type Notice,
} from '@renderer/ui/popups/notices';
import {emptyLiveState} from '@core/schema/live/live';
import type {BibleLookupReply} from '@core/schema/bible/bibleLookup';
import {openBiblePassage} from '@renderer/features/bible/passageActions';
import {
  extendQuickBible,
  outputAdjacentBibleVerse,
  stepLiveQuickBible,
} from '@renderer/features/bible/adjacent/outputAdjacentBibleVerse';
import {
  finishQuickPassage,
  forgetQuickPassage,
} from '@renderer/session/show/quickReturn';
import {useLive} from '@renderer/session/live';
import {openItem, outputSlideOf} from '@renderer/session/show/show';
import {bibleSourceFor} from '@renderer/session/show/showLibrary';
import {beginOutputRequest} from '@renderer/session/show/showOutput';
import {panelApi} from '@fixtures/contracts/ipc/bibleApi';
import {lookupRequest} from '@fixtures/core/bibleLookups';
import {formLookupReply} from '@fixtures/core/bibleReplies';
import {lastLiveCommand} from '@fixtures/renderer/session/liveCommands';
import {seedSampleService} from '@fixtures/renderer/session/sampleService';
import {useShow} from '@renderer/session/show/showStore';

const ends = {previous: 0, next: 2} as const;

/** Opens 요한복음 3:16-18 with one of its verses on output. */
async function setup(position: number, verseNumbers = true) {
  const fixture = panelApi();
  window.llp = fixture.api;
  const reply = await formLookupReply(lookupRequest('요한복음 3:16-18'));
  if (!reply.result.ok) throw new Error('Invalid passage');
  const source = openBiblePassage(reply.result.value, {verseNumbers});
  goLive(source.id, position);
  return {...fixture, source};
}

function goLive(itemId: string, index: number): void {
  const slide = outputSlideOf({itemId, index});
  if (slide === null) throw new Error('No slide');
  const state = emptyLiveState();
  act(() =>
    useLive.setState({state: {...state, layers: {...state.layers, slide}}}),
  );
}

function open() {
  const view = useShow.getState();
  return bibleSourceFor(view, view.openItemId);
}

beforeEach(() => {
  seedSampleService();
  useShow.setState({bibleSources: [], openItemId: null, selectedTile: 0});
  useLive.setState({state: emptyLiveState(), lastStartedItemId: null});
});
afterEach(() => {
  vi.useRealTimers();
  forgetQuickPassage();
  delete window.llp;
});

function mockNotices() {
  let notices: readonly Notice[] = [];
  const report = vi.fn((notice: Notice) => {
    notices = addNotice(notices, notice);
  });
  onTestFinished(
    connectVerseNotices({
      report,
      dismiss: key => {
        notices = removeNotice(notices, key);
      },
    }),
  );
  return {report, cards: () => notices};
}

it.each(['show', 'quick', 'quick field'] as const)(
  'replaces the %s warning on timeout and clears it on a successful retry',
  async key => {
    const fixture = await setup(ends.next);
    const mock = mockNotices();
    if (key !== 'show') finishQuickPassage();
    const press = async () => {
      if (key === 'show') await outputAdjacentBibleVerse('next');
      else if (key === 'quick') {
        expect(extendQuickBible('next', 'quick-step')).toBe(true);
      } else expect(stepLiveQuickBible('next')).toBe(true);
    };
    fixture.lookup
      .mockImplementationOnce(formLookupReply)
      .mockResolvedValueOnce({
        ...lookupRequest(),
        suggestions: [],
        result: {
          ok: false,
          error: {code: 'translation', message: '역본을 사용할 수 없습니다.'},
        },
      });
    await press();
    await waitFor(() => expect(mock.cards()).toHaveLength(1));
    expect(mock.cards()[0]).toMatchObject({
      kind: 'warning',
      title: '구절을 불러올 수 없습니다.',
      detail: '역본을 사용할 수 없습니다.',
    });
    vi.useFakeTimers();
    fixture.lookup.mockReturnValueOnce(new Promise(() => undefined));
    const pending = press();
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS);
    await pending;
    vi.useRealTimers();
    expect(mock.report).toHaveBeenCalledTimes(2);
    expect(mock.cards()).toHaveLength(1);
    expect(mock.cards()[0]?.detail).toBeUndefined();
    expect(open()).toBe(fixture.source);
    expect(fixture.send).not.toHaveBeenCalled();
    await press();
    await waitFor(() => expect(open()?.passage.ref).toBe('요한복음 3:16-19'));
    expect(mock.cards()).toHaveLength(0);
  },
);

it.each(['book', 'chapter'] as const)(
  'stays silent at the end of the %s',
  async scope => {
    const fixture = await setup(ends.next);
    const mock = mockNotices();
    const source = openBiblePassage({
      ...fixture.source.passage,
      ref: '요한복음 21:8',
      verses: [{chapter: 21, verse: 8, text: 'Invented last verse'}],
    });
    goLive(source.id, 0);
    if (scope === 'book') await outputAdjacentBibleVerse('next');
    else {
      finishQuickPassage();
      vi.useFakeTimers();
      expect(extendQuickBible('next', 'quick-step')).toBe(true);
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS);
    }
    expect(fixture.lookup).toHaveBeenCalledOnce();
    expect(mock.report).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
  },
);

describe('quick Bible keyboard extension', () => {
  it.each([
    ['previous', '요한복음 3:15-18', 15],
    ['next', '요한복음 3:16-19', 19],
  ] as const)(
    'extends and outputs the %s edge',
    async (direction, ref, verse) => {
      const fixture = await setup(ends[direction]);
      expect(extendQuickBible(direction, 'quick-step')).toBe(false);
      finishQuickPassage();
      expect(extendQuickBible(direction, 'quick-step')).toBe(true);
      await waitFor(() => {
        expect(open()?.passage.ref).toBe(ref);
        expect(
          lastLiveCommand(fixture.send.mock.calls.at(-1)?.[0]),
        ).toMatchObject({
          type: 'slide.show',
          slide: {verse: {verse}},
        });
      });
    },
  );

  it('leaves an in-range next slide to normal navigation', async () => {
    const fixture = await setup(1);
    finishQuickPassage();
    expect(extendQuickBible('next', 'quick-step')).toBe(false);
    expect(fixture.lookup).not.toHaveBeenCalled();
  });
});

describe('the verse beside the live one', () => {
  it.each([
    ['previous', 1, 16],
    ['next', 1, 18],
  ] as const)(
    'shows the %s one of the passage',
    async (direction, from, verse) => {
      const fixture = await setup(from);
      await outputAdjacentBibleVerse(direction);
      expect(fixture.lookup).not.toHaveBeenCalled();
      expect(
        lastLiveCommand(fixture.send.mock.calls.at(-1)?.[0]),
      ).toMatchObject({
        type: 'slide.show',
        slide: {verse: {verse}},
      });
    },
  );

  it.each([
    ['previous', 15, '요한복음 3:15-18'],
    ['next', 19, '요한복음 3:16-19'],
  ] as const)(
    'adds the %s verse to the passage at its end',
    async (direction, verse, ref) => {
      const fixture = await setup(ends[direction]);
      const before = open()?.slides ?? [];
      await outputAdjacentBibleVerse(direction);
      expect(open()?.passage.ref).toBe(ref);
      expect(open()?.slides).toEqual(
        expect.arrayContaining([...before.slice(1, 2)]),
      );
      expect(
        lastLiveCommand(fixture.send.mock.calls.at(-1)?.[0]),
      ).toMatchObject({type: 'slide.show', slide: {verse: {verse}}});
    },
  );

  it('keeps the numbers off when the passage has none', async () => {
    const fixture = await setup(ends.next, false);
    await outputAdjacentBibleVerse('next');
    expect(lastLiveCommand(fixture.send.mock.calls.at(-1)?.[0])).toMatchObject({
      slide: {texts: {본문: 'Invented book 43, chapter 3, verse 19'}},
    });
  });

  it('does nothing while no verse is on output', async () => {
    const fixture = await setup(1);
    useLive.setState({state: emptyLiveState()});
    await outputAdjacentBibleVerse('next');
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it.each(['another item', 'another output'] as const)(
    'drops an answer that comes after %s',
    async cancel => {
      const fixture = await setup(ends.next);
      const mock = mockNotices();
      let finish: (reply: BibleLookupReply) => void = () => undefined;
      fixture.lookup.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      );
      const pending = outputAdjacentBibleVerse('next');
      if (cancel === 'another item') openItem('song-morning');
      else beginOutputRequest();
      finish({
        ...lookupRequest(),
        suggestions: [],
        result: {
          ok: false,
          error: {code: 'translation', message: '역본을 사용할 수 없습니다.'},
        },
      });
      await pending;
      expect(mock.report).not.toHaveBeenCalled();
      expect(fixture.send).not.toHaveBeenCalled();
    },
  );

  it('keeps the live verse when the next one cannot be read', async () => {
    const fixture = await setup(ends.next);
    fixture.lookup.mockRejectedValueOnce(new Error('Invented failure'));
    await outputAdjacentBibleVerse('next');
    expect(fixture.send).not.toHaveBeenCalled();
    expect(open()?.passage.ref).toBe('요한복음 3:16-18');
  });
});
