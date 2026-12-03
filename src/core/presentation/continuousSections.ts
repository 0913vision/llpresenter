import type {ItemId, ServiceRow, SlideTile} from './model';

interface SectionGeometry {
  readonly tracks: number;
  readonly stride: number;
  readonly rowGap: number;
  readonly inset: number;
  readonly band: number;
  readonly heading: number;
}

export interface ContinuousSection {
  readonly row: ServiceRow;
  readonly tiles: readonly SlideTile[];
  readonly top: number;
  readonly height: number;
  readonly number: number;
}

/** Lays out the whole service once per geometry, including undrawn sections. */
export function continuousSections(
  rows: readonly ServiceRow[],
  tiles: Readonly<Record<ItemId, readonly SlideTile[]>>,
  {tracks, stride, rowGap, inset, band, heading}: SectionGeometry,
): ContinuousSection[] {
  let top = inset;
  let number = 0;
  return rows.map(row => {
    const itemTiles = row.kind === 'header' ? [] : (tiles[row.id] ?? []);
    const tileRows = Math.ceil(itemTiles.length / tracks);
    const height =
      (row.kind === 'header' ? heading : band) +
      (tileRows > 0 ? tileRows * stride - rowGap + inset : 0);
    const section = {row, tiles: itemTiles, top, height, number};
    top += height;
    number += itemTiles.length;
    return section;
  });
}
