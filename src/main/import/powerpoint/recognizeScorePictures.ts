import {createHash} from 'node:crypto';
import {nativeImage} from 'electron';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {
  OCR_BAND_LIMIT,
  type ScorePicturePlacement,
  parseScorePictureGroups,
} from '@core/schema/songs/scoreOcr';
import {type ScoreOcrResult} from '@core/schema/songs/powerpointImport';
import type {ScoreBandRect} from '@core/schema/songs/scoreBandRect';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import type {PowerPointJobs} from '../pptx/powerpointJob';
import {readBoundedPicture} from '../slidePictures/temporaryPictures';
import {
  scoreBands,
  scoreInk,
  mapScoreBandRect,
  type ScoreBand,
  type InkPicture,
} from '@core/slides';
import {bandLyric, readWindowsScoreOcr} from './windowsScoreOcr';
import {currentWindows, windowsPowerShell} from '../../base/windowsPowerShell';

const SCALE = 3;
const MARGIN = 20;
const DECODED_SIDE = 2048;
const OCR_SIDE = 4096;

function bandPng(
  {width, height, ink}: InkPicture,
  requestedScale = SCALE,
): Buffer {
  const pixels = Buffer.alloc(width * height * 4, 255);
  for (const [index, value] of ink.entries()) {
    if (value) pixels.fill(0, index * 4, index * 4 + 3);
  }
  const scale = Math.min(
    requestedScale,
    (OCR_SIDE - MARGIN * 2) / Math.max(width, height),
  );
  const scaled = nativeImage.createFromBitmap(pixels, {width, height}).resize({
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    quality: 'best',
  });
  const size = scaled.getSize();
  const source = scaled.toBitmap();
  const paddedWidth = size.width + MARGIN * 2;
  const paddedHeight = size.height + MARGIN * 2;
  const padded = Buffer.alloc(paddedWidth * paddedHeight * 4, 255);
  for (let y = 0; y < size.height; y++) {
    source.copy(
      padded,
      ((y + MARGIN) * paddedWidth + MARGIN) * 4,
      y * size.width * 4,
      (y + 1) * size.width * 4,
    );
  }
  return nativeImage
    .createFromBitmap(padded, {width: paddedWidth, height: paddedHeight})
    .toPNG();
}

function bandsOf(bytes: Buffer | null, removeMarks: boolean): ScoreBand[] {
  if (bytes === null) return [];
  const decoded = nativeImage.createFromBuffer(bytes);
  if (decoded.isEmpty()) return [];
  const original = decoded.getSize();
  const ratio = Math.min(
    1,
    DECODED_SIDE / Math.max(original.width, original.height),
  );
  const picture =
    ratio === 1
      ? decoded
      : decoded.resize({
          width: Math.max(1, Math.round(original.width * ratio)),
          quality: 'best',
        });
  const {width, height} = picture.getSize();
  return scoreBands(scoreInk(width, height, picture.toBitmap()), removeMarks);
}

async function writeBands({
  printBands,
  working,
  bands,
  bandBounds,
}: {
  readonly printBands: readonly ScoreBand[];
  readonly working: string;
  readonly bands: string[];
  readonly bandBounds: Map<number, ScoreBandRect>;
}): Promise<readonly number[]> {
  const indices: number[] = [];
  if (bands.length >= OCR_BAND_LIMIT) return indices;
  for (const band of printBands) {
    if (bands.length >= OCR_BAND_LIMIT) break;
    const target = join(working, `band-${bands.length}.png`);
    await writeFile(target, bandPng(band));
    indices.push(bands.length);
    bandBounds.set(bands.length, band.rect);
    bands.push(target);
  }
  return indices;
}

interface RecognitionRequest {
  readonly path: string;
  readonly folder: string;
  readonly numbers: readonly number[];
  readonly signal: AbortSignal;
  readonly removeMarks?: boolean;
  readonly onLoading?: (waiting: boolean) => void;
  readonly onSlide?: (done: number) => void;
}

export interface ScoreVision {
  readonly hold?: () => () => void;
  readonly available: (
    signal: AbortSignal,
    loading?: (waiting: boolean) => void,
  ) => Promise<boolean>;
  readonly band: (image: Buffer, signal: AbortSignal) => Promise<string>;
  readonly spacing: (line: string, signal: AbortSignal) => Promise<string>;
  readonly picture: (
    image: Buffer,
    count: number,
    signal: AbortSignal,
  ) => Promise<string[]>;
}

async function recognizePicture({
  picturePath,
  printBands,
  indices,
  recognized,
  vision,
  signal,
}: {
  readonly picturePath: string;
  readonly printBands: readonly InkPicture[];
  readonly indices: readonly number[];
  readonly recognized: Map<number, string>;
  readonly vision: ScoreVision;
  readonly signal: AbortSignal;
}): Promise<boolean> {
  try {
    let whole: string[] | undefined;
    for (const [index, bandIndex] of indices.entries()) {
      signal.throwIfAborted();
      const band = printBands[index];
      if (!band) continue;
      let lyric = await vision.band(bandPng(band, 2), signal);
      if (!lyric) {
        whole ??= await recognizeWhole(picturePath, indices.length, {
          vision,
          signal,
        });
        lyric = whole[index] ?? '';
      }
      if (lyric) recognized.set(bandIndex, await vision.spacing(lyric, signal));
    }
    return true;
  } catch (error) {
    signal.throwIfAborted();
    console.warn('Score vision reading failed', error);
    return false;
  }
}

async function recognizeWhole(
  path: string,
  count: number,
  {
    vision,
    signal,
  }: {readonly vision: ScoreVision; readonly signal: AbortSignal},
): Promise<string[]> {
  const bytes = await readBoundedPicture(path);
  if (bytes === null) return [];
  const picture = nativeImage.createFromBuffer(bytes);
  return picture.isEmpty()
    ? []
    : vision.picture(picture.toPNG(), count, signal);
}

function mappedRects(
  indices: readonly number[],
  bounds: ReadonlyMap<number, ScoreBandRect>,
  placement: ScorePicturePlacement | null | undefined,
): Array<ScoreBandRect | null> {
  return indices.map(index => {
    const band = bounds.get(index);
    return band && placement ? mapScoreBandRect(band, placement) : null;
  });
}

/** Reads only the original placed score pictures and returns lyrics in export order. */
export async function recognizeScorePictures(
  jobs: Pick<PowerPointJobs, 'run'>,
  {
    path,
    folder,
    numbers,
    signal,
    removeMarks = true,
    onLoading,
    onSlide,
  }: RecognitionRequest,
  vision?: ScoreVision,
): Promise<ScoreOcrResult> {
  let useVision = (await vision?.available(signal, onLoading)) ?? false;
  const canRead = useVision || windowsPowerShell(currentWindows()) !== null;
  signal.throwIfAborted();
  const working = join(folder, 'score-ocr');
  await mkdir(working);
  const groups = parseScorePictureGroups(
    await jobs.run({kind: 'scorePictures', path, folder: working}),
  );
  const bands: string[] = [];
  const byPicture = new Map<string, readonly number[]>();
  const bandBounds = new Map<number, ScoreBandRect>();
  const rectsBySlide = new Map<number, Array<ScoreBandRect | null>>();
  const fingerprints = new Map<string, string>();
  const picturesBySlide = new Map<number, string>();
  const bySlide = new Map<number, number[]>();
  const recognized = new Map<number, string>();
  let completed = 0;
  for (const group of groups) {
    const indices: number[] = [];
    const rects: Array<ScoreBandRect | null> = [];
    for (const [position, name] of group.pictures.entries()) {
      signal.throwIfAborted();
      const previous = byPicture.get(name);
      if (previous !== undefined) {
        indices.push(...previous);
        rects.push(
          ...mappedRects(previous, bandBounds, group.placements?.[position]),
        );
        continue;
      }
      const picturePath = join(working, name);
      const bytes = await readBoundedPicture(picturePath);
      if (bytes !== null) {
        fingerprints.set(
          name,
          createHash('sha256').update(bytes).digest('hex'),
        );
      }
      const printBands = canRead ? bandsOf(bytes, removeMarks) : [];
      const cached = await writeBands({
        printBands,
        working,
        bands,
        bandBounds,
      });
      byPicture.set(name, cached);
      if (useVision && vision) {
        useVision = await recognizePicture({
          picturePath,
          printBands,
          indices: cached,
          recognized,
          vision,
          signal,
        });
      }
      indices.push(...cached);
      rects.push(
        ...mappedRects(cached, bandBounds, group.placements?.[position]),
      );
    }
    bySlide.set(group.number, indices);
    rectsBySlide.set(group.number, rects);
    const fingerprintsOfSlide = group.pictures.map(name =>
      fingerprints.get(name),
    );
    if (fingerprintsOfSlide.length > 0 && fingerprintsOfSlide.every(Boolean)) {
      picturesBySlide.set(
        group.number,
        createHash('sha256')
          .update(fingerprintsOfSlide.join(':'))
          .digest('hex'),
      );
    }
    if (useVision) onSlide?.(++completed);
  }
  const reply = await readWindowsScoreOcr(
    {folder: working, paths: bands},
    signal,
  ).catch((error: unknown) => {
    signal.throwIfAborted();
    if (recognized.size === 0) throw error;
    console.warn('Score OCR failed', error);
    return {available: false, bands: []};
  });
  const pictures = numbers.map(number => picturesBySlide.get(number) ?? null);
  if (!reply.available && recognized.size === 0) {
    return {available: false, lyrics: [], pictures};
  }
  const modelRead = recognized.size > 0;
  const other = bands.map((_, index) => bandLyric(reply.bands[index] ?? []));
  for (const [index, text] of other.entries()) {
    signal.throwIfAborted();
    if (!recognized.has(index) && text) {
      recognized.set(index, vision ? await vision.spacing(text, signal) : text);
    }
  }
  signal.throwIfAborted();
  while (completed < numbers.length) onSlide?.(++completed);
  const lyrics = numbers.map(number =>
    (bySlide.get(number) ?? [])
      .map(index => recognized.get(index) ?? '')
      .filter(Boolean)
      .join('\n')
      .slice(0, SLIDE_LIMITS.text),
  );
  const readings = numbers.map(number =>
    (bySlide.get(number) ?? [])
      .filter(index => Boolean(recognized.get(index)))
      .map(index => other[index] ?? '')
      .join('\n')
      .slice(0, SLIDE_LIMITS.text),
  );
  const bandRects = numbers.map((number, slideIndex) =>
    (bySlide.get(number) ?? [])
      .flatMap((index, position) =>
        recognized.get(index)
          ? [rectsBySlide.get(number)?.[position] ?? null]
          : [],
      )
      .slice(
        0,
        Math.min(OCR_BAND_LIMIT, (lyrics[slideIndex] ?? '').split('\n').length),
      ),
  );
  return {
    available: true,
    lyrics,
    bandRects,
    pictures,
    ...(modelRead && reply.available ? {readings} : {}),
  };
}
