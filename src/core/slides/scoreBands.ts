import type {ScoreBandRect} from '@core/schema/songs/scoreBandRect';

/** A binary image with one byte per pixel, 1 for ink. */
export interface InkPicture {
  readonly width: number;
  readonly height: number;
  readonly ink: Uint8Array;
}

/** A squeezed lyric band with its unsqueezed bounds in the original picture. */
export interface ScoreBand extends InkPicture {
  readonly rect: ScoreBandRect;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

const MIN_ROWS = 6;
const ROW_GAP = 2;
const PADDING = 4;

/** Thresholds decoded BGRA pixels, including a white background under transparency. */
export function scoreInk(
  width: number,
  height: number,
  bgra: Uint8Array,
): InkPicture {
  const gray = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  for (let index = 0; index < gray.length; index++) {
    const offset = index * 4;
    const alpha = (bgra[offset + 3] ?? 255) / 255;
    const luminance =
      ((bgra[offset + 2] ?? 255) * 299 +
        (bgra[offset + 1] ?? 255) * 587 +
        (bgra[offset] ?? 255) * 114) /
      1000;
    const value = Math.round(luminance * alpha + 255 * (1 - alpha));
    gray[index] = value;
    histogram[value] = (histogram[value] ?? 0) + 1;
  }
  const threshold = otsu(histogram, gray.length);
  return {width, height, ink: gray.map(value => (value <= threshold ? 1 : 0))};
}

function otsu(histogram: Uint32Array, total: number): number {
  const sum = histogram.reduce(
    (result, count, value) => result + count * value,
    0,
  );
  let weight = 0;
  let darkSum = 0;
  let best = -1;
  let threshold = 128;
  for (const [value, count] of histogram.entries()) {
    weight += count;
    darkSum += count * value;
    if (weight === 0 || weight === total) continue;
    const difference = darkSum / weight - (sum - darkSum) / (total - weight);
    const variance = weight * (total - weight) * difference ** 2;
    if (variance > best) {
      best = variance;
      threshold = value;
    }
  }
  return threshold;
}

function spans(values: readonly number[], gap: number): Span[] {
  const result: Span[] = [];
  let start = -1;
  let end = -1;
  for (const [index, value] of values.entries()) {
    if (!value) continue;
    if (start < 0 || index - end > gap + 1) {
      if (start >= 0) result.push({start, end});
      start = index;
    }
    end = index;
  }
  if (start >= 0) result.push({start, end});
  return result;
}

function staffRows({width, height, ink}: InkPicture): number[] {
  return Array.from({length: height}, (_, y) => {
    let run = 0;
    for (let x = 0; x < width; x++) {
      run = ink[y * width + x] ? run + 1 : 0;
      if (run > width * 0.4) return 1;
    }
    return 0;
  });
}

/** Groups long horizontal lines into staves, ignoring isolated lines. */
export function findStaves(rows: readonly number[]): Span[] {
  const lines = spans(rows, 0);
  if (lines.length < 3) return [];
  const gaps = lines
    .slice(1)
    .map((line, index) => line.start - (lines[index]?.end ?? 0));
  const sorted = [...gaps].sort((a, b) => a - b);
  const spacing = Math.max(2, sorted[Math.floor(sorted.length / 3)] ?? 2);
  const groups: Span[] = [];
  let first = lines[0];
  let last = first;
  let count = 1;
  for (const [index, line] of lines.slice(1).entries()) {
    if ((gaps[index] ?? Infinity) > spacing * 2) {
      if (first && last && count >= 3) {
        groups.push({start: first.start, end: last.end});
      }
      first = line;
      count = 0;
    }
    last = line;
    count++;
  }
  if (first && last && count >= 3) {
    groups.push({start: first.start, end: last.end});
  }
  return groups;
}

function lyricSpan(
  picture: InkPicture,
  rows: readonly number[],
  limit: Span,
): Span | undefined {
  const {width, ink} = picture;
  const counts = Array.from(
    {length: limit.end - limit.start + 1},
    (_, index) => {
      const y = limit.start + index;
      return rows[y]
        ? 0
        : ink
            .subarray(y * width, (y + 1) * width)
            .reduce((sum, value) => sum + value, 0);
    },
  );
  let best: Span | undefined;
  let mostInk = 0;
  for (const block of spans(counts, ROW_GAP)) {
    if (block.end - block.start + 1 < MIN_ROWS) continue;
    const total = counts
      .slice(block.start, block.end + 1)
      .reduce((sum, count) => sum + count, 0);
    if (total <= mostInk) continue;
    mostInk = total;
    best = {start: block.start + limit.start, end: block.end + limit.start};
  }
  return best;
}

function columnInk({width, height, ink}: InkPicture): number[] {
  return Array.from({length: width}, (_, x) => {
    let count = 0;
    for (let y = 0; y < height; y++) count += ink[y * width + x] ?? 0;
    return count;
  });
}

function hasHollowStroke(
  picture: InkPicture,
  columns: Span,
  rows: Span,
): boolean {
  const width = columns.end - columns.start + 1;
  const height = rows.end - rows.start + 1;
  const seen = new Uint8Array(width * height);
  const pending: number[] = [];
  const visit = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (
      seen[index] ||
      picture.ink[(rows.start + y) * picture.width + columns.start + x]
    ) {
      return;
    }
    seen[index] = 1;
    pending.push(index);
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0);
    visit(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    visit(0, y);
    visit(width - 1, y);
  }
  for (let index = pending.pop(); index !== undefined; index = pending.pop()) {
    const x = index % width;
    const y = Math.floor(index / width);
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  return seen.some(
    (value, index) =>
      !value &&
      !picture.ink[
        (rows.start + Math.floor(index / width)) * picture.width +
          columns.start +
          (index % width)
      ],
  );
}

/** Removes an isolated leading verse digit and flat melisma marks. */
export function removeScoreMarks(
  picture: InkPicture,
  textHeight: number,
): InkPicture {
  const {width, height} = picture;
  const ink = picture.ink.slice();
  const blocks = spans(columnInk(picture), 0);
  for (const [index, block] of blocks.entries()) {
    const blockWidth = block.end - block.start + 1;
    const rows = Array.from({length: height}, (_, y) =>
      ink
        .subarray(y * width + block.start, y * width + block.end + 1)
        .some(value => value !== 0)
        ? 1
        : 0,
    );
    const top = rows.indexOf(1);
    const bottom = rows.lastIndexOf(1);
    const blockHeight = bottom - top + 1;
    const next = blocks[index + 1];
    const gap = next === undefined ? 0 : next.start - block.end - 1;
    const digit =
      index === 0 &&
      next !== undefined &&
      gap >= textHeight &&
      blockHeight >= textHeight * 0.6 &&
      (blockWidth <= textHeight * 0.5 ||
        (blockWidth <= textHeight * 0.8 &&
          hasHollowStroke(picture, block, {start: top, end: bottom})));
    const hyphen =
      blockHeight <= Math.max(2, textHeight * 0.2) &&
      blockWidth >= blockHeight * 3 &&
      Math.abs((top + bottom) / 2 - (height - 1) / 2) <= textHeight * 0.3;
    if (!digit && !hyphen) continue;
    for (let y = 0; y < height; y++) {
      ink.fill(0, y * width + block.start, y * width + block.end + 1);
    }
  }
  return {...picture, ink};
}

/** Keeps inked columns and limits each intervening blank run. */
export function squeezeScoreGaps(
  picture: InkPicture,
  maximum: number,
): InkPicture {
  const {width, height, ink} = picture;
  const columns = columnInk(picture);
  const first = columns.findIndex(value => value > 0);
  const last = columns.findLastIndex(value => value > 0);
  const keep: number[] = [];
  let blank = 0;
  for (let x = first; x >= 0 && x <= last; x++) {
    blank = columns[x] ? 0 : blank + 1;
    if (blank <= maximum) keep.push(x);
  }
  const output = new Uint8Array(keep.length * height);
  for (let y = 0; y < height; y++) {
    for (const [index, x] of keep.entries()) {
      output[y * keep.length + index] = ink[y * width + x] ?? 0;
    }
  }
  return {width: keep.length, height, ink: output};
}

function cutBand(
  picture: InkPicture,
  rows: readonly number[],
  {limit, removeMarks}: {readonly limit: Span; readonly removeMarks: boolean},
): ScoreBand | undefined {
  const lyric = lyricSpan(picture, rows, limit);
  if (!lyric) return undefined;
  const textHeight = lyric.end - lyric.start + 1;
  const top = Math.max(limit.start, lyric.start - PADDING);
  const bottom = Math.min(limit.end, lyric.end + PADDING);
  const {width} = picture;
  const ink = picture.ink.slice(top * width, (bottom + 1) * width);
  for (let y = top; y <= bottom; y++) {
    if (rows[y]) ink.fill(0, (y - top) * width, (y - top + 1) * width);
  }
  const band = {width, height: bottom - top + 1, ink};
  const cleaned = removeMarks ? removeScoreMarks(band, textHeight) : band;
  const columns = columnInk(cleaned);
  const left = columns.findIndex(value => value > 0);
  const right = columns.findLastIndex(value => value > 0);
  const squeezed = squeezeScoreGaps(
    cleaned,
    Math.max(3, Math.floor(textHeight / 2)),
  );
  return squeezed.width > 0
    ? {
        ...squeezed,
        rect: {
          x: left / width,
          y: top / picture.height,
          width: (right - left + 1) / width,
          height: (bottom - top + 1) / picture.height,
        },
      }
    : undefined;
}

/** Cuts each staff's lyric line in top-to-bottom order. */
export function scoreBands(
  picture: InkPicture,
  removeMarks = true,
): ScoreBand[] {
  const rows = staffRows(picture);
  const staves = findStaves(rows);
  return staves.flatMap((staff, index) => {
    const limit = {
      start: staff.end + 1,
      end: (staves[index + 1]?.start ?? picture.height) - 1,
    };
    const band = cutBand(picture, rows, {limit, removeMarks});
    return band === undefined ? [] : [band];
  });
}
