import {thumbnailColumns} from '@core/slides';
import {
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import {
  continuousSections,
  isSlideVisible,
  slideReadingTop,
  type ContinuousSection,
} from '@core/presentation';
import {useLive} from '@renderer/session/live';
import {projectedLiveCursor} from '@renderer/session/show/showLibrary';
import {useShow} from '@renderer/session/show/showStore';
import {thumbnailWidth} from '@renderer/ui/choices/thumbnailSize';
import {firstSlideWindowSize} from './useSlideWindow';
import {useGridMeasure} from '@renderer/ui/lists/measure/useGridMeasure';
import {useSlideTransitionProgress} from '../useSlideTransitionProgress';
import {
  endGridPick,
  onScrollGridToItem,
  revealSlideItem,
  usePickedSlideItem,
} from '@renderer/session/show/visibleSlideItem';
import {liveReturn} from '@renderer/session/show/liveReturn';
import type {SlideGridProps} from './SlideGrid';
import {ShowSlideEntry} from '../keyboard/showPanelNavigation';
import styles from './SlideGrid.module.css';
import {tileReflowIds} from './tileReflowIds';
import {useReflow} from '@renderer/ui/panels/useReflow';
import {useContinuousViewport} from './useContinuousViewport';
import {useGridKeepsFocus} from './useGridKeepsFocus';
import {ShowTileMenu, ShowTiles, type TileMenu} from './ShowTiles';
import {useContinuousAnchor} from './useContinuousAnchor';
import {useSlideFollow} from './useSlideFollow';
import {
  onWorkspaceVisible,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';

const BAND = 30;
const HEADING = 37;
const INSET = 14;

interface Viewport {
  readonly top: number;
  readonly height: number;
  readonly stride: number;
  readonly tracks: number;
}

/** The sections that reach into the viewport, one tile row of margin each way. */
function visibleSections(
  sections: readonly ContinuousSection[],
  {top, height, stride}: Viewport,
): ContinuousSection[] {
  return sections.filter(
    section =>
      section.top + section.height >= top - stride &&
      section.top <= top + height + stride,
  );
}

/** The first and the end tile row of a section drawn for the viewport. */
function drawnRows(
  section: ContinuousSection,
  {top, height, stride, tracks}: Viewport,
): {first: number; last: number} {
  const first = Math.max(
    0,
    Math.floor((top - section.top - BAND) / stride) - 1,
  );
  const last = Math.min(
    Math.ceil(section.tiles.length / tracks),
    Math.ceil((top + height - section.top - BAND) / stride) + 1,
  );
  return {first, last: Math.max(first, last)};
}

/** Identifies the sections and tile rows rendered for a viewport position. */
function windowKey(
  sections: readonly ContinuousSection[],
  viewport: Viewport,
): string {
  const active =
    [...sections].reverse().find(section => section.top <= viewport.top + 2)
      ?.row.id ?? sections[0]?.row.id;
  const visible = visibleSections(sections, viewport).map(section => {
    const {first, last} = drawnRows(section, viewport);
    return [section.row.id, first, last];
  });
  return JSON.stringify([active, visible]);
}

/** A service-wide, row-windowed slide surface. */
export function ContinuousSlideGrid({
  columns,
  scalePercent,
  onMeasure,
  onOpenPrep,
  doubleClickPrep = false,
}: SlideGridProps): JSX.Element {
  const keeper = useRef<HTMLDivElement>(null);
  useGridKeepsFocus(keeper);
  const entryRef = useContext(ShowSlideEntry);
  const [menu, setMenu] = useState<TileMenu | null>(null);
  const initialized = useRef(false);
  const slide = useLive(view => view.state?.layers.slide ?? null);
  const cursorIndex = useShow(view => projectedLiveCursor(view, slide)?.index);
  const cursorItem = cursorIndex === undefined ? undefined : slide?.itemId;
  const openItemId = useShow(view => view.openItemId);
  const picked = usePickedSlideItem();
  const rows = useShow(view => view.rows);
  const tiles = useShow(view => view.tiles);
  const progress = useSlideTransitionProgress();
  const {width, gap} = useGridMeasure(
    keeper,
    '[data-continuous-measure]',
    onMeasure,
  );
  const tileWidth = thumbnailWidth(scalePercent);
  const tracks =
    width > 0 ? thumbnailColumns({width, gap}, tileWidth) : columns;
  const windowKeyRef = useRef<
    ((top: number, height: number) => string) | undefined
  >(undefined);
  const {
    metrics,
    control: scrolling,
    bringingLive,
  } = useContinuousViewport(keeper, windowKeyRef, endGridPick);
  const stride =
    width > 0 ? (tileWidth * 9) / 16 + metrics.band + metrics.rowGap : 1;
  const sections = useMemo(
    () =>
      continuousSections(rows, tiles, {
        tracks,
        stride,
        rowGap: metrics.rowGap,
        inset: INSET,
        band: BAND,
        heading: HEADING,
      }),
    [rows, tiles, tracks, stride, metrics.rowGap],
  );
  useReflow(keeper, {
    ids: sections.flatMap(section => [
      `heading:${section.row.id}`,
      ...tileReflowIds(section.tiles, section.row.id),
    ]),
    selector: '[data-reflow-id]',
    attribute: 'data-reflow-id',
    scope: 'continuous-service',
  });
  const liveTile = useMemo(() => {
    const section = sections.find(value => value.row.id === cursorItem);
    if (!section || cursorIndex === undefined || stride <= 1) return null;
    const top = section.top + BAND + Math.floor(cursorIndex / tracks) * stride;
    return {top, bottom: top + stride - metrics.rowGap};
  }, [sections, cursorItem, cursorIndex, stride, tracks, metrics.rowGap]);
  useLayoutEffect(() => {
    windowKeyRef.current = (top, height) =>
      JSON.stringify([
        windowKey(sections, {top, height, stride, tracks}),
        liveTile === null || isSlideVisible(liveTile, {top, height}),
      ]);
  }, [sections, stride, tracks, liveTile]);
  const last = sections.at(-1);
  const total =
    (last?.top ?? INSET) + Math.max(last?.height ?? 0, metrics.height) + INSET;
  const layout = useMemo(
    () => ({sections, tracks, stride, band: BAND}),
    [sections, tracks, stride],
  );
  useContinuousAnchor(keeper, layout, scrolling.position);
  const enter = useEffectEvent((behavior: 'smooth' | 'instant') => {
    const viewport = keeper.current?.parentElement;
    if (
      picked ||
      !viewport ||
      liveTile === null ||
      viewport.clientHeight <= 0
    ) {
      return;
    }
    if (
      isSlideVisible(liveTile, {
        top: viewport.scrollTop,
        height: viewport.clientHeight,
      })
    ) {
      return;
    }
    const top = slideReadingTop(liveTile, viewport.clientHeight);
    if (Math.abs(top - viewport.scrollTop) < 1) return;
    if (behavior === 'instant') scrolling.position(viewport, top);
    else scrolling.toLive(viewport, top);
  });
  useLayoutEffect(() => {
    if (initialized.current || width <= 0 || sections.length === 0) return;
    initialized.current = true;
    const section = sections.find(
      value => value.row.id === useShow.getState().openItemId,
    );
    if (section && keeper.current?.parentElement) {
      keeper.current.parentElement.scrollTop = section.top;
    } else {
      enter('instant');
    }
  }, [sections, width]);
  useSlideFollow({
    keeper,
    tile: picked ? null : liveTile,
    scroll: scrolling.toLive,
  });
  useLayoutEffect(() => {
    const frame = keeper.current ? workspaceFrame(keeper.current) : null;
    return onWorkspaceVisible(frame, () => enter('instant'));
  }, []);
  useEffect(
    () =>
      onScrollGridToItem(itemId => {
        const section = sections.find(value => value.row.id === itemId);
        const viewport = keeper.current?.parentElement;
        if (!section || !viewport) return;
        scrolling.toItem(viewport, section.top);
      }),
    [sections, scrolling],
  );
  useEffect(() => {
    const index = Math.max(
      0,
      sections.findLastIndex(value => value.top <= metrics.top + 2),
    );
    const section =
      sections.slice(index).find(value => value.row.kind !== 'header') ??
      [...sections.slice(0, index)]
        .reverse()
        .find(value => value.row.kind !== 'header');
    if (section && initialized.current) {
      revealSlideItem(section.row.id);
    }
  }, [sections, metrics.top]);
  useEffect(
    () => () => {
      endGridPick();
      revealSlideItem(null);
    },
    [],
  );
  // NOTE(0913vision): The view stays where the user scrolled; 현 위치로 in the
  // footer brings the live slide back to the reading line.
  const returnToLive = useEffectEvent(() => {
    const viewport = keeper.current?.parentElement;
    if (!viewport || liveTile === null) return;
    const top = slideReadingTop(liveTile, viewport.clientHeight);
    if (Math.abs(top - viewport.scrollTop) >= 1) {
      scrolling.toLive(viewport, top);
    }
  });
  useEffect(() => {
    liveReturn.offer(() => returnToLive());
    return () => liveReturn.offer(null);
  }, []);
  useEffect(() => {
    const viewport = keeper.current?.parentElement;
    const away =
      viewport !== undefined &&
      viewport !== null &&
      liveTile !== null &&
      !isSlideVisible(liveTile, {
        top: viewport.scrollTop,
        height: viewport.clientHeight,
      });
    // NOTE(0913vision): While the grid itself brings the live slide into
    // sight, it isn't away, so the blue row stays on LIVE (church check, Nov
    // 28: the row before LIVE showed for a moment at an item change). The
    // operator's own scroll ends that at once.
    liveReturn.report(away && !bringingLive);
  }, [liveTile, metrics.top, metrics.height, bringingLive]);
  const drawn = {top: metrics.top, height: metrics.height, stride, tracks};
  const visible = visibleSections(sections, drawn);
  const target =
    sections.find(
      section =>
        section.row.id === (picked?.id ?? cursorItem ?? openItemId) &&
        section.tiles.length > 0,
    ) ?? sections.find(section => section.tiles.length > 0);
  const groups = visible.filter(section => {
    const {first, last} = drawnRows(section, drawn);
    return last > first && section.tiles.length > 0;
  });
  const [focusedItem, setFocusedItem] = useState<string>();
  const focused = groups.find(section => section.row.id === focusedItem);
  const entry = target && groups.includes(target) ? target : groups[0];
  const stop = focused ?? entry;
  const pendingEntry = useRef(false);
  const focusStop = useEffectEvent(() => {
    keeper.current
      ?.querySelector<HTMLElement>('[role="listbox"][tabindex="0"]')
      ?.focus({preventScroll: true});
  });
  useLayoutEffect(() => {
    if (pendingEntry.current && entry === target) {
      pendingEntry.current = false;
      keeper.current
        ?.querySelector<HTMLElement>('[data-entry-group] [role="listbox"]')
        ?.focus({preventScroll: true});
    }
  }, [entry, target]);
  useEffect(() => {
    if (!entryRef) return;
    entryRef.current = focusStop;
    return () => {
      entryRef.current = null;
    };
  }, [entryRef]);
  // NOTE(0913vision): A windowed-out group needs a mounted entry point until its rows are drawn.
  const revealEntry = () => {
    const viewport = keeper.current?.parentElement;
    if (!viewport || !target || entry === target) return;
    pendingEntry.current = true;
    scrolling.position(viewport, target.top);
  };
  return (
    <div
      ref={keeper}
      onFocusCapture={event => {
        if (event.target.getAttribute('role') !== 'listbox') return;
        const id =
          event.target.closest<HTMLElement>('[data-slide-group]')?.dataset[
            'slideGroup'
          ];
        setFocusedItem(id);
        // NOTE(0913vision): Only focus arriving from another control enters
        // the grid. Focus handed back after a scrolled-out tile left the
        // page has no previous element and must not move the view.
        if (
          event.target.tabIndex === 0 &&
          event.relatedTarget !== null &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          revealEntry();
        }
      }}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          if (event.relatedTarget) pendingEntry.current = false;
          setFocusedItem(undefined);
        }
      }}
      className={styles.keeper}
      data-show-slide-grid="true"
      data-slide-window-size={firstSlideWindowSize(
        tracks,
        metrics.height,
        stride,
      )}
      style={{height: total}}
    >
      <div
        className={`${styles.measureGrid} ${styles.grid}`}
        data-continuous-measure
      />
      {visible.map(section => {
        const {first, last} = drawnRows(section, drawn);
        const start = first * tracks;
        const end = Math.min(section.tiles.length, last * tracks);
        return (
          <div
            key={section.row.id}
            data-slide-group={section.row.id}
            data-entry-group={section === entry ? '' : undefined}
            className={styles.continuousSection}
            style={{top: section.top, height: section.height}}
          >
            {section.row.kind === 'header' ? (
              <div
                data-reflow-id={`heading:${section.row.id}`}
                role="heading"
                aria-level={3}
                className={styles.continuousHeading}
              >
                {section.row.title}
              </div>
            ) : (
              <div
                data-reflow-id={`heading:${section.row.id}`}
                className={styles.continuousBand}
              >
                <span>{section.row.title}</span>
              </div>
            )}
            {end > start ? (
              <div
                style={{
                  position: 'absolute',
                  top: BAND + first * stride,
                  left: 0,
                  right: 0,
                }}
              >
                <ShowTiles
                  gridTabIndex={section === stop ? 0 : -1}
                  itemId={section.row.id}
                  tiles={section.tiles}
                  start={start}
                  end={end}
                  numberOffset={section.number}
                  columns={tracks}
                  tileWidth={tileWidth}
                  live={
                    cursorItem === section.row.id ? (cursorIndex ?? null) : null
                  }
                  progress={progress}
                  onMenu={setMenu}
                  onOpen={doubleClickPrep ? onOpenPrep : undefined}
                  className={styles.continuousTiles}
                />
              </div>
            ) : null}
          </div>
        );
      })}
      {menu !== null ? (
        <ShowTileMenu
          menu={menu}
          onOpenPrep={onOpenPrep}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
