import {
  pickedSlideItem,
  scrollGridToItem,
} from '@renderer/session/show/visibleSlideItem';
import {lyricsSlide} from '@fixtures/core/slides';
import {shownText} from '@fixtures/core/liveSlide';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ContinuousSlideGrid} from '@renderer/features/presentation/grid/ContinuousSlideGrid';
import {
  applyService,
  openItem,
  openNextItem,
  openPreviousItem,
} from '@renderer/session/show/show';
import {useLive} from '@renderer/session/live';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {emptyLiveState, type LiveSlideMove} from '@core/schema/live/live';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import {liveReturn} from '@renderer/session/show/liveReturn';
import {SlidePanelMeta} from '@renderer/features/presentation/grid/SlidePanel';
import {useShow} from '@renderer/session/show/showStore';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';

class Observer implements ResizeObserver {
  static all: Observer[] = [];
  targets = new Set<Element>();
  constructor(private readonly callback: ResizeObserverCallback) {
    Observer.all.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  report(width = 600): void {
    for (const target of this.targets) {
      const contentRect = DOMRectReadOnly.fromRect({width, height: 300});
      this.callback(
        [
          {
            target,
            contentRect,
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          },
        ],
        this,
      );
    }
  }
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', Observer);
  window.llp = mockLlpApi();
  useLive.setState({state: null, lastStartedItemId: null});
  applyService({
    id: 'service',
    name: 'Service',
    revision: 1,
    readOnly: false,
    rows: [
      {id: 'one', kind: 'song', title: 'First'},
      {id: 'header', kind: 'header', title: 'Section'},
      {id: 'two', kind: 'song', title: 'Second'},
      {id: 'empty', kind: 'song', title: 'Empty'},
    ],
    tiles: {
      one: [
        {
          slide: lyricsSlide(1, 'First slide'),
          auto: {},
          caption: null,
          labelColor: 'none',
        },
      ],
      two: [
        {
          slide: lyricsSlide(2, 'Second slide'),
          auto: {},
          caption: null,
          labelColor: 'none',
        },
      ],
    },
  });
  openItem('one');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Observer.all = [];
  delete window.llp;
});

it('wraps fixed-width tiles as the grid narrows', () => {
  render(<ContinuousSlideGrid columns={4} scalePercent={125} />);
  const grid = () => screen.getAllByRole('listbox', {name: '슬라이드'})[0];
  act(() => Observer.all.forEach(observer => observer.report(760)));
  expect(grid()?.style.getPropertyValue('--thumb-width')).toBe('300px');
  expect(grid()?.style.getPropertyValue('--thumb-columns')).toBe('2');
  act(() => Observer.all.forEach(observer => observer.report(280)));
  expect(grid()?.style.getPropertyValue('--thumb-width')).toBe('300px');
  expect(grid()?.style.getPropertyValue('--thumb-columns')).toBe('1');
});

it('windows ordered item bands, scrolls to a requested item, and outputs its tile', () => {
  const send = vi.fn<(command: LiveCommand) => void>();
  window.llp = mockLlpApi({live: {send}});
  const {container} = render(
    <div>
      <ContinuousSlideGrid columns={4} scalePercent={100} />
    </div>,
  );
  const keeper = container.querySelector<HTMLElement>('[data-show-slide-grid]');
  if (!keeper?.parentElement) throw new Error('Missing viewport');
  const viewport = keeper.parentElement;
  Object.defineProperty(viewport, 'clientHeight', {value: 1000});
  viewport.scrollTo = vi.fn();
  act(() => Observer.all.forEach(observer => observer.report()));
  expect(screen.getByText('First')).toBeTruthy();
  const heading = screen.getByRole('heading', {name: 'Section'});
  expect(heading.textContent).toBe('Section');
  expect(screen.getByText('Empty').parentElement?.textContent).toBe('Empty');
  // NOTE(0913vision): A band shows the item's name and no slide count.
  expect(screen.getByText('Second').parentElement?.textContent).toBe('Second');
  expect(screen.getByText('Second')).toBeTruthy();
  expect(screen.getAllByRole('option')).toHaveLength(2);
  act(() => {
    scrollGridToItem('two');
  });
  expect(viewport.scrollTo).toHaveBeenCalled();
  const second = screen.getAllByRole('option')[1];
  if (!second) throw new Error('Missing second slide');
  fireEvent.click(second);
  expect(useShow.getState().openItemId).toBe('two');
  const command = send.mock.lastCall?.[0];
  const slide =
    command?.type === 'live.batch'
      ? command.commands.find(child => child.type === 'slide.show')
      : command;
  expect(slide).toMatchObject({
    type: 'slide.show',
    origin: 'grid-click',
    slide: {itemId: 'two'},
  });
});

it('shows the next item in the panel header when a section heading is at the top and nothing is live', () => {
  const {container} = render(
    <>
      <div data-testid="panel-meta">
        <SlidePanelMeta />
      </div>
      <div>
        <ContinuousSlideGrid columns={4} scalePercent={100} />
      </div>
    </>,
  );
  const viewport = container.querySelector<HTMLElement>(
    '[data-show-slide-grid]',
  )?.parentElement;
  if (!viewport) throw new Error('Missing viewport');
  Object.defineProperty(viewport, 'clientHeight', {value: 300});
  viewport.scrollTo = vi.fn();
  act(() => Observer.all.forEach(observer => observer.report()));
  const section = screen.getByRole('heading', {name: 'Section'}).parentElement;
  if (!section) throw new Error('Missing section');
  viewport.scrollTop = Number.parseFloat(section.style.top);
  fireEvent.scroll(viewport);
  expect(screen.getByTestId('panel-meta').textContent).toBe('Second');
});

function setLive(itemId: string): void {
  const state = emptyLiveState();
  act(() =>
    useLive.setState({
      state: {
        ...state,
        layers: {
          ...state.layers,
          slide: {
            itemId,
            position: 0,
            ...shownText(['Live']),
          },
        },
      },
    }),
  );
}

function measuredViewport({withOrder = false, height = 300} = {}): HTMLElement {
  const {container} = render(
    <>
      {withOrder ? <ServiceOrderList /> : null}
      <div data-testid="panel-meta">
        <SlidePanelMeta />
      </div>
      <ContinuousSlideGrid columns={4} scalePercent={100} />
    </>,
  );
  const viewport = container.querySelector<HTMLElement>(
    '[data-show-slide-grid]',
  )?.parentElement;
  if (!viewport) throw new Error('Missing viewport');
  Object.defineProperty(viewport, 'clientHeight', {value: height});
  viewport.scrollTo = vi.fn();
  act(() => Observer.all.forEach(observer => observer.report()));
  return viewport;
}

it('exposes one group to Tab, following the chosen item and then the live item', () => {
  measuredViewport({height: 1000});
  const groups = screen.getAllByRole('listbox', {name: '슬라이드'});
  const stops = () => groups.filter(group => group.tabIndex === 0);
  expect(groups).toHaveLength(2);
  expect(stops()).toEqual([groups[0]]);
  act(() => openItem('two'));
  expect(stops()).toEqual([groups[1]]);
  setLive('one');
  expect(stops()).toEqual([groups[0]]);
  act(() => groups[1]?.focus());
  expect(stops()).toEqual([groups[1]]);
  act(() => groups[1]?.blur());
  expect(stops()).toEqual([groups[0]]);
});

it('does not follow a click after a key press even when the tile is clipped', () => {
  goLive('one');
  const viewport = measuredViewport({height: 180});
  vi.mocked(viewport.scrollTo).mockClear();
  fireEvent.keyDown(window, {key: 'ArrowDown', code: 'ArrowDown'});
  goLive('two', 'grid-click');
  expect(viewport.scrollTo).not.toHaveBeenCalled();
});

it('returns to the live tile after scrolling it out of view', () => {
  setLive('one');
  const viewport = measuredViewport({height: 360});
  fireEvent.wheel(viewport);
  viewport.scrollTop = 400;
  fireEvent.scroll(viewport);
  expect(liveReturn.get()).toBe('away');
  vi.mocked(viewport.scrollTo).mockClear();
  act(() => liveReturn.go());
  expect(viewport.scrollTo).toHaveBeenCalledWith(
    expect.objectContaining({top: 0, behavior: 'smooth'}),
  );
});

/** A service of six songs of four slides each, taller than the view. */
function applyLongService(): void {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  applyService({
    id: 'service',
    name: 'Service',
    revision: 2,
    readOnly: false,
    rows: ids.map(id => ({id, kind: 'song', title: `Song ${id}`})),
    tiles: Object.fromEntries(
      ids.map((id, at) => [
        id,
        [1, 2, 3, 4].map(n => ({
          slide: lyricsSlide(at * 10 + n, `${id} ${n}`),
          auto: {},
          caption: null,
          labelColor: 'none' as const,
        })),
      ]),
    ),
  });
  openItem('a');
}

it('lands on a distant clicked order item immediately and keeps its position while another item is live', () => {
  applyLongService();
  const viewport = measuredViewport({withOrder: true});
  goLive('a', 'grid-click');
  const samples = [viewport.scrollTop];
  viewport.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    if (typeof options !== 'object' || options.behavior !== 'instant') return;
    viewport.scrollTop = options.top ?? viewport.scrollTop;
    samples.push(viewport.scrollTop);
  });

  const row = screen.getByRole('option', {name: /Song f/});
  fireEvent.click(row);
  expect(screen.getByTestId('panel-meta').textContent).toBe('Song f');
  const band = viewport.querySelector('[data-reflow-id="heading:f"]');
  expect(band?.parentElement?.style.top).toBe(`${viewport.scrollTop}px`);
  expect(samples).toHaveLength(2);
  expect(samples[1]).toBeGreaterThan(samples[0] ?? 0);
  fireEvent.scroll(viewport);
  expect(viewport.scrollTop).toBe(samples[1]);
  expect(pickedSlideItem()?.id).toBe('f');
});

it('keeps a nearby item pick smooth', () => {
  applyLongService();
  const viewport = measuredViewport();
  act(() => scrollGridToItem('b'));
  expect(viewport.scrollTo).toHaveBeenLastCalledWith(
    expect.objectContaining({behavior: 'smooth'}),
  );
});

it('keeps the same target offset as earlier bands leave and rejoin the window', () => {
  applyLongService();
  const viewport = measuredViewport({height: 720});
  const band = (id: string) =>
    viewport.querySelector(`[data-reflow-id="heading:${id}"]`);
  const original = band('c')?.parentElement?.style.top;
  expect(original).toBeTruthy();
  expect(band('a')).toBeTruthy();

  viewport.scrollTop = Number.parseFloat(original ?? '');
  fireEvent.scroll(viewport);
  expect(band('a')).toBeNull();
  expect(band('c')?.parentElement?.style.top).toBe(original);

  viewport.scrollTop = 14;
  fireEvent.scroll(viewport);
  expect(band('a')).toBeTruthy();
  expect(band('c')?.parentElement?.style.top).toBe(original);
});

it('anchors the visible tile row when a narrower continuous grid reflows', () => {
  applyLongService();
  goLive('a');
  const viewport = measuredViewport({height: 720});
  viewport.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    if (typeof options === 'object') viewport.scrollTop = options.top ?? 0;
  });
  const bandTop = (): number => {
    const band = viewport.querySelector<HTMLElement>(
      '[data-reflow-id="heading:b"]',
    );
    return Number.parseFloat(band?.parentElement?.style.top ?? '');
  };
  viewport.scrollTop = bandTop() + 30 + 135 + 7;
  fireEvent.scroll(viewport);
  act(() => Observer.all.forEach(observer => observer.report(340)));
  expect(viewport.scrollTop).toBe(bandTop() + 30 + 2 * 135 + 7);
  expect(viewport.scrollTo).toHaveBeenLastCalledWith(
    expect.objectContaining({behavior: 'instant'}),
  );
});

function liveGrid(): HTMLElement {
  applyLongService();
  goLive('a', 'grid-click');
  return measuredViewport({withOrder: true});
}

function scrollPastLiveSlide(viewport: HTMLElement): void {
  vi.mocked(viewport.scrollTo).mockClear();
  fireEvent.wheel(viewport);
  viewport.scrollTop = 600;
  fireEvent.scroll(viewport);
  expect(viewport.querySelector('[data-slide-group="a"]')).toBeNull();
}

function gridTabStop(viewport: HTMLElement): HTMLElement {
  const stop = viewport.querySelector<HTMLElement>(
    '[role="listbox"][tabindex="0"]',
  );
  if (!stop) throw new Error('Missing grid tab stop');
  return stop;
}

it('keeps the wheel position and keyboard in the grid when the focused live tile leaves the window', () => {
  const viewport = liveGrid();
  const tile = viewport.querySelector<HTMLElement>(
    '[data-slide-group="a"] [role="option"]',
  );
  if (!tile) throw new Error('Missing live tile');
  act(() => tile.focus());
  expect(document.activeElement).toBe(tile);
  scrollPastLiveSlide(viewport);
  expect(tile.isConnected).toBe(false);
  expect(viewport.scrollTop).toBe(600);
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  expect(viewport.contains(document.activeElement)).toBe(true);
  expect(document.activeElement?.getAttribute('role')).toBe('listbox');
});

it('reveals the live group when Tab brings focus from the service order', () => {
  const viewport = liveGrid();
  const entryTop = viewport.scrollTop;
  scrollPastLiveSlide(viewport);
  const row = screen.getByRole('option', {name: /Song a/});
  act(() => row.focus());
  expect(document.activeElement).toBe(row);
  const stop = gridTabStop(viewport);
  fireEvent.keyDown(row, {key: 'Tab'});
  act(() => stop.focus());
  expect(viewport.scrollTo).toHaveBeenCalledWith({
    top: entryTop,
    behavior: 'instant',
  });
});

it('keeps the view when a programmatic focus has no previous element', () => {
  const viewport = liveGrid();
  scrollPastLiveSlide(viewport);
  const stop = gridTabStop(viewport);
  expect(document.activeElement).toBe(document.body);
  act(() => stop.focus({preventScroll: true}));
  expect(document.activeElement).toBe(stop);
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  expect(viewport.scrollTop).toBe(600);
});

it('keeps the keyboard in the grid when the band that held it scrolls out of its window', () => {
  applyLongService();
  const viewport = measuredViewport();
  const first = screen.getAllByRole('listbox')[0];
  if (!first) throw new Error('Missing listbox');
  act(() => first.focus());
  fireEvent.wheel(viewport);
  viewport.scrollTop = 600;
  fireEvent.scroll(viewport);
  expect(first.isConnected).toBe(false);
  expect(document.activeElement?.getAttribute('role')).toBe('listbox');
  expect(viewport.contains(document.activeElement)).toBe(true);
});

it('lets the grid go once the operator clicks elsewhere', () => {
  applyLongService();
  const viewport = measuredViewport();
  const first = screen.getAllByRole('listbox')[0];
  if (!first) throw new Error('Missing listbox');
  act(() => first.focus());
  fireEvent.pointerDown(document.body);
  act(() => first.blur());
  fireEvent.wheel(viewport);
  viewport.scrollTop = 600;
  fireEvent.scroll(viewport);
  expect(document.activeElement).toBe(document.body);
});

/** Puts a slide live, optionally with the move version inside an item start. */
function goLive(
  itemId: string,
  origin: LiveSlideMove['origin'] = 'navigation',
  {position = 0, startsItem = false} = {},
): void {
  const slideId = useShow.getState().tiles[itemId]?.[position]?.slide.id;
  if (slideId === undefined) throw new Error(`No slide in ${itemId}`);
  const state = useLive.getState().state ?? emptyLiveState();
  const version = state.version + 1;
  act(() =>
    useLive.setState({
      state: {
        ...state,
        version,
        slideMove: {
          version: startsItem ? version + 1 : version,
          from: state.slideMove?.to ?? null,
          to: {itemId, slideId, position},
          origin,
        },
        layers: {
          ...state.layers,
          slide: {...shownText(['Live']), itemId, position, slideId},
        },
      },
    }),
  );
}

it('scrolls to each selected item and names it until another slide goes live', () => {
  applyLongService();
  const viewport = measuredViewport();
  goLive('a', 'grid-click');
  const header = screen.getByTestId('panel-meta');
  const bandTop = (id: string): number => {
    const group = viewport.querySelector<HTMLElement>(
      `[data-slide-group="${id}"]`,
    );
    if (!group) throw new Error(`Missing slide group ${id}`);
    return Number.parseFloat(group.style.top);
  };
  const second = bandTop('b');
  act(() => openNextItem());
  expect(viewport.scrollTo).toHaveBeenLastCalledWith({
    top: second,
    behavior: 'smooth',
  });
  expect(header.textContent).toBe('Song b');
  viewport.scrollTop = second;
  fireEvent.scroll(viewport);
  const third = bandTop('c');
  act(() => openNextItem());
  expect(viewport.scrollTo).toHaveBeenLastCalledWith({
    top: third,
    behavior: 'smooth',
  });
  expect(header.textContent).toBe('Song c');
  viewport.scrollTop = third;
  fireEvent.scroll(viewport);
  act(() => openPreviousItem());
  expect(viewport.scrollTo).toHaveBeenLastCalledWith({
    top: second,
    behavior: 'smooth',
  });
  expect(header.textContent).toBe('Song b');
  vi.mocked(viewport.scrollTo).mockClear();
  goLive('a', 'navigation', {position: 1});
  expect(viewport.scrollTo).toHaveBeenCalledWith({top: 0, behavior: 'smooth'});
  expect(header.textContent).toContain('Song a');
});

it('returns to the live row on the next key after starting by key and looking ahead', () => {
  applyLongService();
  const viewport = measuredViewport();
  goLive('a', 'navigation', {startsItem: true});
  goLive('b', 'navigation', {startsItem: true});
  const firstTarget = vi.mocked(viewport.scrollTo).mock.lastCall;
  expect(firstTarget).toBeDefined();
  act(() => scrollGridToItem('f'));
  viewport.scrollTop = 900;
  fireEvent.scroll(viewport);
  expect(liveReturn.get()).toBe('away');
  vi.mocked(viewport.scrollTo).mockClear();

  goLive('b', 'navigation', {position: 1});
  expect(vi.mocked(viewport.scrollTo).mock.lastCall).toEqual(firstTarget);
  expect(liveReturn.get()).toBe('here');
});

it('keeps the picked item when a later state repeats the same move', () => {
  applyLongService();
  const viewport = measuredViewport();
  goLive('a', 'navigation', {startsItem: true});
  act(() => scrollGridToItem('f'));
  viewport.scrollTop = 900;
  fireEvent.scroll(viewport);
  vi.mocked(viewport.scrollTo).mockClear();
  const state = useLive.getState().state;
  if (!state) throw new Error('Missing live state');
  act(() =>
    useLive.setState({
      state: {...structuredClone(state), version: state.version + 1},
    }),
  );
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  expect(pickedSlideItem()?.id).toBe('f');
});

it('keeps the live slide in sight while the grid itself scrolls to it', () => {
  applyLongService();
  goLive('a');
  const viewport = measuredViewport();
  expect(liveReturn.get()).toBe('here');
  goLive('e');
  expect(viewport.scrollTo).toHaveBeenCalledWith(
    expect.objectContaining({behavior: 'smooth'}),
  );
  expect(liveReturn.get()).toBe('here');
});

it('keeps the wheel position through clear and restore, then follows a new navigation move', () => {
  applyLongService();
  goLive('a');
  const viewport = measuredViewport();
  vi.mocked(viewport.scrollTo).mockClear();
  viewport.scrollTop = 400;
  fireEvent.wheel(viewport);
  fireEvent.scroll(viewport);
  const live = useLive.getState().state;
  if (!live) throw new Error('Missing live state');
  act(() =>
    useLive.setState({state: {...live, layers: {...live.layers, slide: null}}}),
  );
  act(() => useLive.setState({state: live}));
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  expect(liveReturn.get()).toBe('away');
  goLive('a', 'grid-click');
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  goLive('e');
  expect(viewport.scrollTo).toHaveBeenCalledWith(
    expect.objectContaining({behavior: 'smooth'}),
  );
});

it('stops a smooth scroll of its own when the operator turns the wheel', () => {
  applyLongService();
  goLive('a');
  const viewport = measuredViewport();
  goLive('e');
  expect(viewport.scrollTo).toHaveBeenCalledWith(
    expect.objectContaining({behavior: 'smooth'}),
  );
  viewport.scrollTop = 120;
  fireEvent.wheel(viewport);
  expect(viewport.scrollTo).toHaveBeenLastCalledWith({
    top: 120,
    behavior: 'instant',
  });
});

it('drops the picked row when the operator wheels the grid on the way to it', () => {
  applyLongService();
  goLive('a');
  const viewport = measuredViewport();
  act(() => scrollGridToItem('e'));
  expect(pickedSlideItem()?.id).toBe('e');
  fireEvent.wheel(viewport);
  expect(pickedSlideItem()).toBeNull();
});

it('changes the track count while keeping the tile width after resizing', () => {
  const onMeasure = vi.fn();
  render(
    <ContinuousSlideGrid
      columns={4}
      scalePercent={100}
      onMeasure={onMeasure}
    />,
  );
  const grid = () => screen.getAllByRole('listbox', {name: '슬라이드'})[0];
  act(() => Observer.all.forEach(observer => observer.report(563.5)));
  expect(grid()?.style.getPropertyValue('--thumb-columns')).toBe('2');
  expect(grid()?.style.getPropertyValue('--thumb-width')).toBe('240px');
  act(() => Observer.all.forEach(observer => observer.report(954.5)));
  expect(grid()?.style.getPropertyValue('--thumb-columns')).toBe('3');
  expect(grid()?.style.getPropertyValue('--thumb-width')).toBe('240px');
  expect(onMeasure).toHaveBeenLastCalledWith(
    expect.objectContaining({width: 954.5}),
  );
});
