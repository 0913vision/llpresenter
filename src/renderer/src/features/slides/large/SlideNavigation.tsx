import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  type JSX,
  type ReactNode,
} from 'react';
import {peersOf} from '@core/presentation';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import {themeOfSlide} from '@core/theme';
import {useThemes} from '@renderer/platform/documents/themes';
import {Button} from '@renderer/ui/buttons/Button';
import {classNames} from '@renderer/ui/classNames';
import {EditorThumbnail} from '../rows/EditorThumbnail';
import plate from '../rows/EditorSlidePlate.module.css';
import styles from './SlideNavigation.module.css';

interface Navigation {
  readonly index: number;
  readonly navigate: (id: SlideId) => void;
}

export function SlidePaging({
  index,
  count,
  previous,
  next,
  navigate,
}: Navigation & {
  readonly count: number;
  readonly previous: SlideId | undefined;
  readonly next: SlideId | undefined;
}): JSX.Element {
  return (
    <div
      className={styles.paging}
      onMouseDown={event => event.preventDefault()}
    >
      <Button
        aria-label="이전 슬라이드"
        nativeDisabled
        disabled={previous === undefined}
        onClick={() => {
          if (previous !== undefined) navigate(previous);
        }}
      >
        ‹
      </Button>
      <span>
        {index + 1} / {count}
      </span>
      <Button
        aria-label="다음 슬라이드"
        nativeDisabled
        disabled={next === undefined}
        onClick={() => {
          if (next !== undefined) navigate(next);
        }}
      >
        ›
      </Button>
    </div>
  );
}

export function SlideColumn({
  tiles,
  index,
  navigate,
}: Navigation & {
  readonly tiles: readonly ShowTile[];
}): JSX.Element {
  const column = useRef<HTMLDivElement>(null);
  const jump = useRef(navigate);
  useLayoutEffect(() => {
    jump.current = navigate;
  }, [navigate]);
  const themes = useThemes(state => state.themes);
  // NOTE(0913vision): Only a theme that fits texts together depends on other slides' contents.
  const thumbnails = useMemo(() => {
    const ids = new Set<string>();
    const checked = new Set<string>();
    for (const {slide} of tiles) {
      if (checked.has(slide.theme)) continue;
      checked.add(slide.theme);
      if (peersOf(tiles, themeOfSlide(themes, slide)) !== undefined) {
        ids.add(slide.theme);
      }
    }
    return tiles.map((tile, at) => (
      <EditorThumbnail
        key={tile.slide.id}
        tile={tile}
        number={at + 1}
        tiles={ids.has(tile.slide.theme) ? tiles : undefined}
      />
    ));
  }, [tiles, themes]);
  useLayoutEffect(() => {
    const viewport = column.current;
    if (viewport === null || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          entry.target.toggleAttribute('data-outside', !entry.isIntersecting);
        }
      },
      {root: viewport, rootMargin: '100px 0px'},
    );
    for (const tile of viewport.children) {
      observer.observe(tile);
    }
    return () => observer.disconnect();
  }, [tiles]);
  useLayoutEffect(() => {
    const current = column.current?.children.item(index);
    if (typeof current?.scrollIntoView === 'function') {
      current.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
  }, [index, tiles.length]);
  return (
    <div
      ref={column}
      className={styles.column}
      role="group"
      aria-label="슬라이드 탐색"
    >
      {tiles.map((tile, at) => (
        <ColumnTile
          key={tile.slide.id}
          label={`슬라이드 ${at + 1} ${tile.caption ?? ''}`}
          id={tile.slide.id}
          active={at === index}
          jump={jump}
        >
          {thumbnails[at]}
        </ColumnTile>
      ))}
    </div>
  );
}

const ColumnTile = memo(
  ({
    label,
    id,
    active,
    jump,
    children,
  }: {
    readonly label: string;
    readonly id: SlideId;
    readonly active: boolean;
    readonly jump: {readonly current: Navigation['navigate']};
    readonly children: ReactNode;
  }): JSX.Element => (
    <button
      className={classNames(plate.row, plate.grid, styles.tile)}
      aria-label={label}
      data-active={active}
      aria-current={active}
      tabIndex={-1}
      type="button"
      onMouseDown={event => event.preventDefault()}
      onClick={() => jump.current(id)}
    >
      {children}
    </button>
  ),
);
