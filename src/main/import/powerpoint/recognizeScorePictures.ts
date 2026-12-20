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

function bandPng({width, height, ink}: InkPicture): Buffer {
  const pixels = Buffer.alloc(width * height * 4, 255);
  for (const [index, value] of ink.entries()) {
    if (value) pixels.fill(0, index * 4, index * 4 + 3);
  }
  const scale = Math.min(
    SCALE,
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
  path,
  working,
  bands,
  removeMarks,
}: {
  readonly path: string;
  readonly working: string;
  readonly bands: string[];
  readonly removeMarks: boolean;
}): Promise<readonly number[]> {
  const indices: number[] = [];
  if (bands.length >= OCR_BAND_LIMIT) return indices;
  for (const band of await bandsOf(path, removeMarks)) {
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
}

/** Reads only the original placed score pictures and returns lyrics in export order. */
export async function recognizeScorePictures(
  jobs: Pick<PowerPointJobs, 'run'>,
  {path, folder, numbers, signal, removeMarks = true}: RecognitionRequest,
): Promise<ScoreOcrResult> {
  if (windowsPowerShell(currentWindows()) === null) {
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
  for (const group of groups) {
    const indices: number[] = [];
    for (const name of group.pictures) {
      signal.throwIfAborted();
      let cached = byPicture.get(name);
      if (cached === undefined) {
        cached = await writeBands({
          path: join(working, name),
          working,
          bands,
          removeMarks,
        });
        byPicture.set(name, cached);
      }
      indices.push(...cached);
    }
    bySlide.set(group.number, indices);
  }
  const reply = await readWindowsScoreOcr(
    {folder: working, paths: bands},
    signal,
  );
  if (!reply.available) return {available: false, lyrics: []};
  const lyrics = numbers.map(number =>
    (bySlide.get(number) ?? [])
      .map(index => bandLyric(reply.bands[index] ?? []))
      .filter(Boolean)
      .join('\n')
      .slice(0, SLIDE_LIMITS.text),
  );
  return {available: true, lyrics};
}
