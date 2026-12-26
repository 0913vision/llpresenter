import {
  onScrollGridToItem,
  revealSlideItem,
} from '@renderer/session/show/visibleSlideItem';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import {emptyLiveState, type SlideLayer} from '@core/schema/live/live';
import type {ShowService} from '@core/schema/services/showService';
import type {Slide} from '@core/schema/slides/slide';
import {slideTiles} from '@core/slides/tiles';
import {useThemes} from '@renderer/platform/documents/themes';
import {useLive} from '@renderer/session/live';
import {
  applyService,
  hasSlideHotKey,
  notesOfLiveSlide,
  openItem,
  openNextItem,
  openPreviousItem,
  outputBoundarySlide,
  outputHotKey,
  outputNext,
  outputPrevious,
  outputSlideOf,
  outputTile,
  revealLiveItem,
  selectTile,
  setAtLastSlide,
  startServiceSync,
} from '@renderer/session/show/show';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {themes} from '@fixtures/core/themeOutput';
import {
  sampleService,
  seedSampleService,
} from '@fixtures/renderer/session/sampleService';
import {useShow} from '@renderer/session/show/showStore';
import {liveReturn} from '@renderer/session/show/liveReturn';
import {tilesOf} from '@renderer/session/show/showCursor';

const sent: LiveCommand[] = [];
let stop = (): void => undefined;

function commands() {
  return sent.flatMap(command =>
    command.type === 'live.batch' ? command.commands : [command],
  );
}
function shown() {
  return commands().flatMap(command =>
    command.type === 'slide.show' ? [command.slide] : [],
  );
}
function updates() {
  return commands().flatMap(command =>
    command.type === 'slide.update' ? [command.slide] : [],
  );
}

/** Puts a slide on output, as main answers a command. */
function goLive(itemId: string, index: number): SlideLayer {
  const slide = outputSlideOf({itemId, index});
  if (slide === null) throw new Error(`No slide ${itemId} ${index}`);
  const state = emptyLiveState();
  useLive.setState({
    state: {...state, layers: {...state.layers, slide}},
    lastStartedItemId: itemId,
  });
  sent.length = 0;
  return slide;
}

/** A service of one item of each list of slides, in order. */
function serviceOf(
  decks: Readonly<Record<string, readonly Slide[]>>,
  revision = 2,
): ShowService {
  return {
    ...sampleService,
    revision,
    rows: Object.keys(decks).map(id => ({kind: 'song', id, title: id})),
    tiles: Object.fromEntries(
      Object.entries(decks).map(([id, slides]) => [
        id,
        slideTiles(slides, {kind: 'song', title: id}),
      ]),
    ),
  };
}

beforeEach(() => {
  sent.length = 0;
  window.llp = mockLlpApi({
    live: {
      get: async () => emptyLiveState(),
      send: command => sent.push(command),
      subscribe: () => () => undefined,
    },
    service: {
      get: () => new Promise<ShowService>(() => undefined),
      subscribe: () => () => undefined,
    },
  });
  useThemes.setState({themes: themes()});
  useLive.setState({state: null, lastStartedItemId: null, commandVersion: 0});
  seedSampleService();
  useShow.setState({openItemId: null, selectedTile: 0, bibleSources: []});
  stop = startServiceSync();
});

afterEach(() => {
  stop();
  setAtLastSlide('stop');
  delete window.llp;
});

describe('live slide notes', () => {
  it('follows the current and next output slide while browsing a different item', () => {
    applyService(
      serviceOf({
        first: [
          {...lyricsSlide(1, 'first text'), notes: 'Current cue'},
          {...lyricsSlide(2, 'next text'), notes: 'Next cue'},
        ],
        second: [{...lyricsSlide(3, 'other text'), notes: 'Other item cue'}],
      }),
    );
    const live = goLive('first', 0);
    openItem('second');
    expect(notesOfLiveSlide(useShow.getState(), live)).toEqual({
      current: 'Current cue',
      next: 'Next cue',
    });
    expect(JSON.stringify(live)).not.toContain('cue');

    const last = goLive('first', 1);
    expect(notesOfLiveSlide(useShow.getState(), last)).toEqual({
      current: 'Next cue',
      next: null,
    });
    setAtLastSlide('nextItem');
    expect(notesOfLiveSlide(useShow.getState(), last)).toEqual({
      current: 'Next cue',
      next: 'Other item cue',
    });
  });

  it('has no cues when there is no live slide or its identity is absent', () => {
    const slide = goLive('song-morning', 0);
    const view = useShow.getState();
    expect(notesOfLiveSlide(view, null)).toBeNull();
    expect(notesOfLiveSlide(view, {...slide, itemId: 'missing'})).toBeNull();
  });
});

describe('opening and selecting', () => {
  it('opens an item at its first slide, and keeps the selection of an open one', () => {
    openItem('song-morning');
    selectTile(2);
    openItem('song-morning');
    expect(useShow.getState().selectedTile).toBe(2);
    openItem('song-river');
    expect(useShow.getState().selectedTile).toBe(0);
    expect(sent).toEqual([]);
  });

  it('goes through the items that can be output, without outputting', () => {
    openItem('song-morning');
    openNextItem();
    expect(useShow.getState().openItemId).toBe('song-river');
    openPreviousItem();
    openPreviousItem();
    openPreviousItem();
    expect(useShow.getState().openItemId).toBe('countdown');
    expect(sent).toEqual([]);
  });

  it('comes back to the live item after another was looked at', () => {
    openItem('song-morning');
    goLive('song-morning', 1);
    openItem('psalm-23');
    revealLiveItem();
    expect(useShow.getState().openItemId).toBe('song-morning');
  });

  it('brings the live slide back into the continuous view when its item is already open', () => {
    openItem('song-morning');
    goLive('song-morning', 1);
    const back = vi.fn();
    liveReturn.offer(back);
    liveReturn.report(true);
    revealLiveItem();
    expect(useShow.getState().openItemId).toBe('song-morning');
    expect(back).toHaveBeenCalledOnce();
    liveReturn.report(false);
    revealLiveItem();
    expect(back).toHaveBeenCalledOnce();
    liveReturn.offer(null);
    expect(sent).toEqual([]);
  });

  it('keeps the selected slide when slides are added before it', () => {
    const [first, second, third] = [1, 2, 3].map(number =>
      lyricsSlide(number, `${number}`),
    );
    if (!first || !second || !third) throw new Error('Missing slides');
    applyService(serviceOf({deck: [first, second]}));
    openItem('deck');
    selectTile(1);
    applyService(serviceOf({deck: [third, first, second]}, 3));
    expect(useShow.getState().selectedTile).toBe(2);
  });

  it('starts over in another service, and drops an older revision of this one', () => {
    openItem('song-morning');
    applyService({...sampleService, revision: 0, rows: []});
    expect(useShow.getState().openItemId).toBe('song-morning');
    applyService({...sampleService, id: 'other', revision: 0});
    expect(useShow.getState().openItemId).toBe('countdown');
    expect(sent).toEqual([]);
  });
});

describe('outputting a slide', () => {
  it('sends the slide with its texts, its theme, and what comes next', () => {
    outputTile({itemId: 'song-morning', index: 0});
    const [tile, next] = tilesOf('song-morning');
    expect(shown()).toHaveLength(1);
    expect(shown()[0]).toMatchObject({
      itemId: 'song-morning',
      position: 0,
      slideId: tile?.slide.id,
      theme: tile?.slide.theme,
      texts: tile?.slide.texts,
      next: next?.slide.texts['가사'],
    });
    expect(useShow.getState()).toMatchObject({
      openItemId: 'song-morning',
      selectedTile: 0,
    });
  });

  it('sends nothing for a slide that is not there', () => {
    outputTile({itemId: 'song-morning', index: 9});
    expect(sent).toEqual([]);
  });

  it('starts an item only once', () => {
    const id = '00000000-0000-4000-8000-00000000000a';
    applyService(
      serviceOf({[id]: [lyricsSlide(1, '가'), lyricsSlide(2, '나')]}),
    );
    outputTile({itemId: id, index: 0});
    expect(commands().map(command => command.type)).toContain('item.start');
    goLive(id, 0);
    outputTile({itemId: id, index: 1});
    expect(commands().map(command => command.type)).not.toContain('item.start');
  });

  it('shows the first or the last slide of the open item, not of the live one', () => {
    openItem('song-river');
    goLive('song-morning', 1);
    outputBoundarySlide('last');
    outputBoundarySlide('first');
    expect(shown().map(slide => [slide.itemId, slide.position])).toEqual([
      ['song-river', 2],
      ['song-river', 0],
    ]);
  });
});

describe('다음 항목 and 이전 항목', () => {
  it('with nothing live, go on from the item a continuous grid scrolled to, and scroll to the item they open', () => {
    const asked: string[] = [];
    const stop = onScrollGridToItem(itemId => asked.push(itemId));
    openItem('song-morning');
    revealSlideItem('song-river');
    openNextItem();
    expect(useShow.getState().openItemId).toBe('psalm-23');
    expect(asked).toEqual(['psalm-23']);
    revealSlideItem(null);
    stop();
  });

  it('go on from the live item, whatever the list or the grid points at', () => {
    const stop = onScrollGridToItem(() => undefined);
    openItem('song-morning');
    goLive('song-river', 0);
    revealSlideItem('song-morning');
    openNextItem();
    expect(useShow.getState().openItemId).toBe('psalm-23');
    openItem('psalm-23');
    openPreviousItem();
    expect(useShow.getState().openItemId).toBe('song-morning');
    revealSlideItem(null);
    stop();
  });
});

describe('next and previous', () => {
  it('goes to the slides beside the live one', () => {
    openItem('song-morning');
    goLive('song-morning', 1);
    outputNext();
    goLive('song-morning', 1);
    outputNext();
    expect(shown()[0]?.position).toBe(2);
    goLive('song-morning', 1);
    outputPrevious();
    expect(shown()[0]?.position).toBe(0);
  });

  it('goes on from the cleared slide after a clear', () => {
    openItem('song-morning');
    goLive('song-morning', 1);
    const live = useLive.getState().state;
    if (live === null) throw new Error('No live state');
    useLive.setState({
      state: {
        ...live,
        layers: {...live.layers, slide: null},
        item: {
          id: 'song-morning',
          kind: 'song',
          source: 'service',
          slidePosition: 1,
          contentCleared: true,
        },
      },
    });
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 2});
    sent.length = 0;
    outputPrevious();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 0});
  });

  it('goes on from the song after a picture from the 미디어 panel took its place', () => {
    openItem('song-morning');
    goLive('song-morning', 1);
    const live = useLive.getState().state;
    if (live === null) throw new Error('No live state');
    useLive.setState({
      state: {
        ...live,
        layers: {...live.layers, slide: null},
        item: {id: 'media-cross', kind: 'media', source: 'external'},
      },
    });
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 2});
    sent.length = 0;
    outputPrevious();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 0});
  });

  it('starts the open item over once no item is live', () => {
    openItem('song-morning');
    goLive('song-morning', 2);
    useLive.setState({state: emptyLiveState()});
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 0});
  });

  it('starts another open item from its first slide after a clear', () => {
    openItem('song-river');
    const state = emptyLiveState();
    useLive.setState({
      state: {
        ...state,
        item: {
          id: 'song-morning',
          kind: 'song',
          source: 'service',
          slidePosition: 1,
        },
      },
    });
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-river', position: 0});
  });

  it('stops after the last slide and keeps the selection', () => {
    openItem('song-morning');
    goLive('song-morning', 3);
    selectTile(3);
    outputNext();
    expect(shown()).toEqual([]);
    expect(useShow.getState()).toMatchObject({
      openItemId: 'song-morning',
      selectedTile: 3,
    });
  });

  it('goes on with the next item when that is chosen, over a section', () => {
    setAtLastSlide('nextItem');
    openItem('song-river');
    goLive('song-river', 2);
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'psalm-23', position: 0});
    expect(useShow.getState().openItemId).toBe('psalm-23');
  });

  it('goes back to the last slide of the item before when that is chosen', () => {
    setAtLastSlide('nextItem');
    openItem('song-river');
    goLive('song-river', 0);
    outputPrevious();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 3});
  });

  it('does nothing after the last slide of the service', () => {
    setAtLastSlide('nextItem');
    openItem('psalm-23');
    goLive('psalm-23', 2);
    outputNext();
    expect(shown()).toEqual([]);
  });

  it('stays in the live song when another item is opened to look ahead', () => {
    goLive('song-morning', 1);
    openItem('song-river');
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 2});
  });

  it('starts the item 다음 항목 reached, at its first slide', () => {
    goLive('song-morning', 1);
    openNextItem();
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-river', position: 0});
  });

  it('forgets the item 다음 항목 reached once another slide goes live', () => {
    goLive('song-morning', 1);
    openNextItem();
    goLive('song-river', 0);
    openItem('song-river');
    goLive('song-morning', 0);
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 1});
  });

  it('step on from the item they reached while it is pending, and the other key undoes a press', () => {
    goLive('song-morning', 0);
    openNextItem();
    expect(useShow.getState().openItemId).toBe('song-river');
    openNextItem();
    expect(useShow.getState().openItemId).toBe('psalm-23');
    openPreviousItem();
    openPreviousItem();
    expect(useShow.getState().openItemId).toBe('song-morning');
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 1});
  });

  it('does not bring the reached item back when the slide it was reached on goes out again', () => {
    goLive('song-morning', 1);
    openNextItem();
    goLive('song-morning', 0);
    goLive('song-morning', 1);
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 2});
  });

  it('forgets the item 다음 항목 reached once another slide of the live song goes out', () => {
    goLive('song-morning', 1);
    openNextItem();
    goLive('song-morning', 0);
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 1});
  });

  it('starts the item 다음 항목 reached only while the continuous grid still marks it', () => {
    const stopGrid = onScrollGridToItem(() => undefined);
    goLive('song-morning', 1);
    openNextItem();
    revealSlideItem('song-river');
    revealSlideItem('psalm-23');
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'song-morning', position: 2});
    stopGrid();
    revealSlideItem(null);
  });

  it('plays the transition of the live slide backward on the way back', () => {
    const transition = {kind: 'push', dir: 'left', sec: 1} as const;
    applyService(
      serviceOf({
        deck: [lyricsSlide(1, '가'), lyricsSlide(2, '나', {transition})],
      }),
    );
    openItem('deck');
    goLive('deck', 1);
    outputPrevious();
    expect(shown()[0]).toMatchObject({
      position: 0,
      reverseTransition: transition,
    });
    outputTile({itemId: 'deck', index: 1});
    expect(shown()[1]?.transition).toEqual(transition);
    expect(shown()[1]?.reverseTransition).toBeUndefined();
  });
});

describe('the next text', () => {
  it('is empty after the last slide, and the first slide of the next item when going on', () => {
    applyService(
      serviceOf({
        one: [lyricsSlide(1, '가')],
        맑은시냇물: [lyricsSlide(2, '나')],
      }),
    );
    const slide = goLive('one', 0);
    expect(slide.next).toBeNull();
    setAtLastSlide('nextItem');
    expect(updates()).toHaveLength(1);
    expect(updates()[0]?.next).toBe('나');
  });

  it('preserves a transferred next-item preview while the next key still stops', () => {
    const service = serviceOf({
      one: [lyricsSlide(1, '가')],
      two: [lyricsSlide(2, '나')],
    });
    applyService({...service, nextItemPreview: true});
    openItem('one');
    expect(goLive('one', 0).next).toBe('나');
    outputNext();
    expect(shown()).toEqual([]);
    setAtLastSlide('nextItem');
    applyService({
      ...service,
      revision: service.revision + 1,
      nextItemPreview: false,
    });
    expect(goLive('one', 0).next).toBeNull();
  });

  it('is the own text of the next slide when it has one', () => {
    applyService(
      serviceOf({
        deck: [lyricsSlide(1, '가'), lyricsSlide(2, '나', {next: '후렴으로'})],
      }),
    );
    expect(outputSlideOf({itemId: 'deck', index: 0})?.next).toBe('후렴으로');
  });

  it('follows an edit of the next slide while a slide is live', () => {
    applyService(
      serviceOf({deck: [lyricsSlide(1, '가'), lyricsSlide(2, '나')]}),
    );
    goLive('deck', 0);
    applyService(
      serviceOf({deck: [lyricsSlide(1, '가'), lyricsSlide(2, '다')]}, 3),
    );
    expect(updates()).toHaveLength(1);
    expect(updates()[0]?.next).toBe('다');
    expect(shown()).toEqual([]);
  });
});

describe('a live slide that is edited', () => {
  it('sends one slide update when only an object position changes', () => {
    const first = lyricsSlide(1, '가');
    applyService(serviceOf({deck: [first]}));
    const live = goLive('deck', 0);
    const key = `${first.theme}:audience:00000000-0000-4000-9000-000000000001`;
    const elementFrames = {[key]: {x: 20, y: 140, w: 1640, h: 450}};
    const deck = [{...first, elementFrames}];
    applyService(serviceOf({deck}, 3));
    applyService(serviceOf({deck}, 4));
    expect(commands()).toEqual([
      {type: 'slide.update', slide: {...live, elementFrames}},
    ]);
  });

  it('sends one slide update when only the live box override changes', () => {
    const first = lyricsSlide(1, '가');
    const next = lyricsSlide(2, '나');
    applyService(serviceOf({deck: [first, next]}));
    const live = goLive('deck', 0);
    const frame = {x: 20, y: 140, w: 1640, h: 450};
    const boxOverrides = {가사: {frame, color: '#F5D570'}};
    const deck = [{...first, boxOverrides}, next];

    applyService(serviceOf({deck}, 3));
    applyService(serviceOf({deck}, 4));
    expect(commands()).toEqual([
      {type: 'slide.update', slide: {...live, boxOverrides}},
    ]);
  });

  it('follows its text without being shown again', () => {
    applyService(
      serviceOf({deck: [lyricsSlide(1, '가'), lyricsSlide(2, '나')]}),
    );
    goLive('deck', 0);
    applyService(
      serviceOf({deck: [lyricsSlide(1, '가나'), lyricsSlide(2, '나')]}, 3),
    );
    expect(updates()[0]?.texts).toEqual({가사: '가나'});
    expect(shown()).toEqual([]);
  });

  it('sends nothing when nothing it shows changed', () => {
    const deck = [lyricsSlide(1, '가'), lyricsSlide(2, '나')];
    applyService(serviceOf({deck}));
    goLive('deck', 0);
    applyService(serviceOf({deck: deck.map(slide => ({...slide}))}, 3));
    expect(sent).toEqual([]);
  });

  it('goes on with the slide after it when it was deleted', () => {
    const [first, second, third] = [1, 2, 3].map(number =>
      lyricsSlide(number, `${number}`),
    );
    if (!first || !second || !third) throw new Error('Missing slides');
    applyService(serviceOf({deck: [first, second, third]}));
    openItem('deck');
    goLive('deck', 1);
    applyService(serviceOf({deck: [first, third]}, 3));
    outputNext();
    expect(shown()[0]?.slideId).toBe(third.id);
  });

  it('goes on with the next item when its item was deleted', () => {
    const decks = {
      one: [lyricsSlide(1, '가')],
      two: [lyricsSlide(2, '나'), lyricsSlide(3, '다')],
      three: [lyricsSlide(4, '라')],
    };
    applyService(serviceOf(decks));
    openItem('two');
    goLive('two', 0);
    applyService(serviceOf({one: decks.one, three: decks.three}, 3));
    outputNext();
    expect(shown()[0]).toMatchObject({itemId: 'three', position: 0});
  });
});

describe('hot keys', () => {
  const decks = () => ({
    one: [lyricsSlide(1, '가', {hotKey: 'KeyQ'}), lyricsSlide(2, '나')],
    two: [lyricsSlide(3, '다'), lyricsSlide(4, '라', {hotKey: 'KeyW'})],
  });

  it('shows the slide with the key in the open item', () => {
    applyService(serviceOf(decks()));
    goLive('one', 0);
    openItem('two');
    expect(hasSlideHotKey('KeyW')).toBe(true);
    expect(outputHotKey('KeyW')).toBe(true);
    expect(shown()[0]).toMatchObject({itemId: 'two', position: 1});
    expect(useShow.getState().selectedTile).toBe(1);
  });

  it('does nothing for a key of another item, or with no item open', () => {
    applyService(serviceOf(decks()));
    goLive('one', 0);
    openItem('two');
    expect(outputHotKey('KeyQ')).toBe(false);
    useShow.setState({openItemId: null});
    expect(outputHotKey('KeyQ')).toBe(false);
    expect(sent).toEqual([]);
  });
});

it('sends the slides that are sized together with the live one', () => {
  const slides = [1, 2, 3].map(number =>
    slideOf(number, 'scripture', {texts: {본문: `${number}`}}),
  );
  applyService(serviceOf({word: [...slides, lyricsSlide(4, '가')]}));
  const together = outputSlideOf({itemId: 'word', index: 0})?.peers;
  expect(together?.map(peer => peer.texts['본문'])).toEqual(['1', '2', '3']);
  expect(outputSlideOf({itemId: 'word', index: 3})?.peers).toBeUndefined();
});
