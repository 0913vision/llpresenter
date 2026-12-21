import {nativeImage} from 'electron';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {
  OCR_BAND_LIMIT,
  parseScorePictureGroups,
} from '@core/schema/songs/scoreOcr';
import {type ScoreOcrResult} from '@core/schema/songs/powerpointImport';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import type {PowerPointJobs} from '../pptx/powerpointJob';
import {readBoundedPicture} from '../slidePictures/temporaryPictures';
import {scoreBands, scoreInk, type InkPicture} from './scoreBands';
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

async function bandsOf(
  path: string,
  removeMarks: boolean,
): Promise<InkPicture[]> {
  const bytes = await readBoundedPicture(path);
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
}: {
  readonly printBands: readonly InkPicture[];
  readonly working: string;
  readonly bands: string[];
}): Promise<readonly number[]> {
  const indices: number[] = [];
  if (bands.length >= OCR_BAND_LIMIT) return indices;
  for (const band of printBands) {
    if (bands.length >= OCR_BAND_LIMIT) break;
    const target = join(working, `band-${bands.length}.png`);
    await writeFile(target, bandPng(band));
    indices.push(bands.length);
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
  readonly onSlide?: (done: number) => void;
}

export interface ScoreVision {
  readonly available: (signal: AbortSignal) => Promise<boolean>;
  readonly band: (image: Buffer, signal: AbortSignal) => Promise<string>;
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
      let lyric = await vision.band(bandPng(band, 1), signal);
      if (!lyric) {
        whole ??= await recognizeWhole(picturePath, indices.length, {
          vision,
          signal,
        });
        lyric = whole[index] ?? '';
      }
      recognized.set(bandIndex, lyric);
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

/** Reads only the original placed score pictures and returns lyrics in export order. */
export async function recognizeScorePictures(
  jobs: Pick<PowerPointJobs, 'run'>,
  {
    path,
    folder,
    numbers,
    signal,
    removeMarks = true,
    onSlide,
  }: RecognitionRequest,
  vision?: ScoreVision,
): Promise<ScoreOcrResult> {
  let useVision = (await vision?.available(signal)) ?? false;
  if (!useVision && windowsPowerShell(currentWindows()) === null) {
    return {available: false, lyrics: []};
  }
  signal.throwIfAborted();
  const working = join(folder, 'score-ocr');
  await mkdir(working);
  const groups = parseScorePictureGroups(
    await jobs.run({kind: 'scorePictures', path, folder: working}),
  );
  const bands: string[] = [];
  const byPicture = new Map<string, readonly number[]>();
  const bySlide = new Map<number, number[]>();
  const recognized = new Map<number, string>();
  let completed = 0;
  for (const group of groups) {
    const indices: number[] = [];
    for (const name of group.pictures) {
      signal.throwIfAborted();
      const previous = byPicture.get(name);
      if (previous !== undefined) {
        indices.push(...previous);
        continue;
      }
      const picturePath = join(working, name);
      const printBands = await bandsOf(picturePath, removeMarks);
      const cached = await writeBands({
        printBands,
        working,
        bands,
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
    }
    bySlide.set(group.number, indices);
    if (useVision) onSlide?.(++completed);
  }
  const remaining = bands.flatMap((path, index) =>
    recognized.has(index) ? [] : [{path, index}],
  );
  if (remaining.length > 0 || !useVision) {
    const reply = await readWindowsScoreOcr(
      {folder: working, paths: remaining.map(band => band.path)},
      signal,
    ).catch((error: unknown) => {
      signal.throwIfAborted();
      if (recognized.size === 0) throw error;
      console.warn('Fallback score OCR failed', error);
      return {available: false, bands: []};
    });
    if (!reply.available && recognized.size === 0) {
      return {available: false, lyrics: []};
    }
    for (const [index, band] of remaining.entries()) {
      recognized.set(band.index, bandLyric(reply.bands[index] ?? []));
    }
  }
  while (completed < numbers.length) onSlide?.(++completed);
  const lyrics = numbers.map(number =>
    (bySlide.get(number) ?? [])
      .map(index => recognized.get(index) ?? '')
      .filter(Boolean)
      .join('\n')
      .slice(0, SLIDE_LIMITS.text),
  );
  return {available: true, lyrics};
}
