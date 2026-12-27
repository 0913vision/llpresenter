import {memo, type JSX} from 'react';
import {tileCaption} from '@core/slides';
import {sameJson} from '@core/common/sameJson';
import type {ShowTile} from '@core/schema/services/showService';
import {TilePicture, useMissingFileOf} from '@renderer/pictures/TilePicture';
import {
  SlideHotKey,
  SlideThumbnailBand,
} from '@renderer/ui/tiles/SlideThumbnail';
import {
  MissingFileBadge,
  missingFileText,
} from '@renderer/ui/tiles/MissingFile';
import styles from '../SlideEditor.module.css';

interface ThumbnailProps {
  readonly tile: ShowTile;
  readonly tiles: readonly ShowTile[] | undefined;
  readonly number: number;
  readonly onLabel?: ((anchor: HTMLElement) => void) | undefined;
  readonly labelOpen?: boolean | undefined;
}

/** The grid picture and its band, also used by the large view's column. */
export const EditorThumbnail = memo(
  ({tile, tiles, number, onLabel, labelOpen}: ThumbnailProps): JSX.Element => {
    const {slide, labelColor} = tile;
    const missingFile = useMissingFileOf()(slide);
    const band = (
      <SlideThumbnailBand
        number={number}
        {...tileCaption(tile)}
        labelColor={labelColor}
        transition={slide.transition}
      />
    );
    return (
      <div
        className={styles.thumbnail}
        data-editor-thumbnail
        data-state={missingFile === undefined ? undefined : 'warning'}
      >
        <div
          className={styles.thumbnailCanvas}
          title={
            missingFile === undefined ? undefined : missingFileText(missingFile)
          }
        >
          <TilePicture tile={tile} tiles={tiles} />
          {missingFile === undefined ? null : <MissingFileBadge />}
          <SlideHotKey hotKey={slide.hotKey} />
        </div>
        {onLabel === undefined ? (
          band
        ) : (
          <button
            type="button"
            className={styles.bandButton}
            aria-label={`${slide.label ?? '이름표 없음'} ${number}`}
            aria-expanded={labelOpen}
            onClick={event => onLabel(event.currentTarget)}
          >
            {band}
          </button>
        )}
      </div>
    );
  },
  (before, after) =>
    before.number === after.number &&
    before.onLabel === after.onLabel &&
    before.labelOpen === after.labelOpen &&
    sameJson(before.tiles, after.tiles) &&
    sameJson(before.tile, after.tile),
);
