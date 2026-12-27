import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {useEffect, useMemo, useState, type JSX} from 'react';
import {singleLineName} from '@core/common/singleLineName';
import type {LlpApi} from '@contracts/ipc/api';
import type {ServiceItemId, SongId} from '@core/schema/common/ids';
import {hasSlides, isItemOfKind} from '@core/schema/services/service';
import type {ShowLibrarySong} from '@core/schema/songs/showLibrarySong';
import {itemTiles, tileCaption, type ThumbnailGridMeasure} from '@core/slides';
import {useLabelColors} from '@renderer/features/labels/labels';
import type {Report} from '@renderer/session/service/serviceEdit';
import {detailsScale} from '@renderer/platform/thumbnailScale';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {
  useOpenService,
  useServiceItem,
} from '@renderer/session/service/openService';
import {outputSlideOf} from '@renderer/session/show/show';
import {usePrepTarget} from '@renderer/session/prepTarget';
import {Button} from '@renderer/ui/buttons/Button';
import {GridFooter} from '@renderer/ui/lists/GridFooter';
import {Spinner} from '@renderer/ui/tiles/Spinner';
import {ThumbnailSizeControl} from '@renderer/ui/choices/ThumbnailSizeControl';
import {sectionItemCount} from './sectionItemCount';
import {DetailsInfo} from './DetailsInfo';
import {DetailsSlides} from './DetailsSlides';
import {
  PreviewPicture,
  SlidePreview,
  usePreviewScreen,
} from '../../slides/SlidePreview';
import {SlideSidePanel} from '../../slides/SlideSidePanel';
import styles from './DetailsPanel.module.css';
import {readLibrarySong} from '@renderer/features/songs/library/readLibrarySong';
import {editorTask} from '@renderer/platform/editorTask';

/**
 * What the 세부정보 panel describes: an item of the service, or a song of the
 * library.
 */
export type DetailsTarget =
  | {readonly kind: 'item'; readonly itemId: ServiceItemId}
  | {readonly kind: 'song'; readonly songId: SongId};

const LABEL = '세부정보';

/** The song of the library that is selected. */
function useLibrarySong(
  api: LlpApi,
  songId: SongId | null,
  report: Report,
): ShowLibrarySong | null {
  const [song, setSong] = useState<ShowLibrarySong | null>(null);
  useEffect(() => {
    if (songId === null) return undefined;
    let active = true;
    editorTask(
      readLibrarySong(api, songId, {
        key: 'details:library',
        report,
        wanted: () => active,
      }).then(value => {
        if (active && value !== undefined) setSong(value);
      }),
    );
    return () => {
      active = false;
    };
  }, [api, songId, report]);
  return song?.songId === songId ? song : null;
}

/** Details of the selected source; selecting a slide never changes output. */
export function DetailsPanel({
  target,
  api,
  onOpenItem,
  onOpenSong,
  report,
}: {
  readonly target: DetailsTarget | null;
  readonly api: LlpApi;
  /** Opens an item in the editor, at a slide. */
  readonly onOpenItem: (itemId: string, position: number) => void;
  readonly onOpenSong: (songId: SongId, position: number) => void;
  readonly report: Report;
}): JSX.Element {
  const scale = detailsScale.use();
  const [grid, setGrid] = useState<ThumbnailGridMeasure>();
  const colors = useLabelColors();
  const screen = usePreviewScreen();
  const order = useOpenService(view => view.service?.order);
  const readOnly = useOpenService(view => view.readOnly);
  const item = useServiceItem(target?.kind === 'item' ? target.itemId : null);
  const songId = target?.kind === 'song' ? target.songId : null;
  const library = useLibrarySong(api, songId, report);
  const key =
    target === null
      ? 'none'
      : target.kind === 'item'
        ? `item:${target.itemId}`
        : `song:${target.songId}`;
  const selection = usePrepTarget(view => view.preview);
  const slidesItem = item !== undefined && hasSlides(item) ? item : undefined;
  const tiles = useMemo(
    () =>
      slidesItem === undefined
        ? (library?.tiles ?? [])
        : itemTiles(slidesItem, colors),
    [slidesItem, library, colors],
  );
  if (item !== undefined && isItemOfKind(item, 'header')) {
    const name = singleLineName(item.name);
    return (
      <SlideSidePanel label={LABEL}>
        <div className={styles.title} title={name}>
          {name}
        </div>
        <div className={styles.meta}>
          구역, 항목 {sectionItemCount(order ?? [], item.id)}개
        </div>
      </SlideSidePanel>
    );
  }
  if (slidesItem === undefined && library === null) {
    return (
      <SlideSidePanel label={LABEL}>
        {songId !== null ? (
          <Spinner size="sm" />
        ) : (
          <EmptyState text="선택한 항목 없음" />
        )}
      </SlideSidePanel>
    );
  }
  const count = tiles.length;
  const selected =
    selection?.scope === key
      ? Math.max(
          0,
          tiles.findIndex(entry => entry.slide.id === selection.slideId),
        )
      : 0;
  const nextAtEnd =
    slidesItem === undefined
      ? null
      : (outputSlideOf({itemId: slidesItem.id, index: count - 1})?.next ??
        null);
  const preview = {tiles, screen, nextAtEnd};
  // NOTE(0913vision): The slide list shows one screen, the first, also while
  // the preview above shows every screen.
  const listView = screen.views[0] ?? {id: undefined, role: 'audience'};
  const edit = (index: number): void => {
    if (slidesItem !== undefined) onOpenItem(slidesItem.id, index);
    else if (library !== null) onOpenSong(library.songId, index);
  };
  return (
    <SlideSidePanel
      label={LABEL}
      screen={screen}
      footer={
        <GridFooter
          count={count}
          zoom={
            <ThumbnailSizeControl
              compact
              value={scale}
              fit={{grid}}
              onChange={detailsScale.show}
              onCommit={value => detailsScale.save(value, api.ui)}
            />
          }
        />
      }
    >
      <SlidePreview {...preview} index={selected} />
      <DetailsInfo
        item={slidesItem}
        reason={readOnly ? NEWER_FILE_REASON : undefined}
        onOpenSong={id => onOpenSong(id, 0)}
        report={report}
      />
      <div className={styles.slidesHead}>
        <p className={styles.slidesTitle}>슬라이드</p>
        <Button icon="edit" onClick={() => edit(selected)}>
          편집
        </Button>
      </div>
      <DetailsSlides
        count={count}
        ids={tiles.map(entry => entry.slide.id)}
        scope={key}
        scale={scale}
        onMeasure={setGrid}
        selected={selected}
        onSelect={index => {
          const slideId = tiles[index]?.slide.id;
          if (slideId !== undefined) {
            usePrepTarget.setState({preview: {scope: key, slideId}});
          }
        }}
        onEdit={edit}
        captionAt={index => tileCaption(tiles[index])}
        colorAt={index => tiles[index]?.labelColor ?? 'none'}
        transitionAt={index => tiles[index]?.slide.transition}
        picture={index => (
          <PreviewPicture
            tiles={tiles}
            index={index}
            view={listView}
            nextAtEnd={nextAtEnd}
          />
        )}
      />
    </SlideSidePanel>
  );
}
