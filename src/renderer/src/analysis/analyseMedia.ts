import {coverCrop, type Crop} from '@core/media';
import type {PixelSize} from '@core/common/pixelSize';
import {
  MAX_ANALYSIS_MESSAGE_LENGTH,
  type AnalysisFailureReason,
  type AnalysisJob,
  type AnalysisReply,
} from '@core/schema/media/mediaAnalysis';

/** Where a video's thumbnail is taken, or half way through a shorter video. */
export const THUMBNAIL_FRAME_SECONDS = 1;

/** The JPEG quality of a thumbnail, from 0 to 1. */
export const THUMBNAIL_QUALITY = 0.8;

/** Leave most of the analysis budget for loading metadata. */
export const FRAME_TIMEOUT_MS = 2000;

/** Give Chromium time to paint between attempts on the same frame. */
export const FRAME_STEP_MS = 25;

/** Mean brightness below 16 of 255 hides most detail in a small tile. */
const DARK_THRESHOLD = 16;

/** Sample the middle and late scenes without seeking to the closing fade. */
const LATER_SHARES = [0.6, 0.8];

interface Thumbnail {
  readonly jpeg: string;
  readonly dark: boolean;
}

/** What the analysis page reads files with, so tests can stand in for it. */
export interface AnalysisDom {
  readonly createVideo: () => HTMLVideoElement;
  readonly createAudio: () => HTMLAudioElement;
  readonly createImage: () => HTMLImageElement;
  /** The thumbnail as a JPEG data URL; null when the canvas can't draw. */
  readonly drawThumbnail: (
    source: HTMLVideoElement | HTMLImageElement,
    crop: Crop,
    size: PixelSize,
  ) => Thumbnail | null;
}

const MEDIA_ERROR_REASONS: Readonly<Record<number, AnalysisFailureReason>> = {
  1: 'aborted',
  2: 'network',
  3: 'decode',
  4: 'unsupported',
};

/** Draws a thumbnail on a canvas. */
export function drawOnCanvas(
  source: HTMLVideoElement | HTMLImageElement,
  crop: Crop,
  size: PixelSize,
): Thumbnail | null {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(
    source,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size.width,
    size.height,
  );
  const dark =
    source instanceof HTMLVideoElement ? videoDarkness(context, size) : false;
  if (dark === null) return null;
  return {jpeg: canvas.toDataURL('image/jpeg', THUMBNAIL_QUALITY), dark};
}

function videoDarkness(
  context: CanvasRenderingContext2D,
  size: PixelSize,
): boolean | null {
  const pixels = context.getImageData(0, 0, size.width, size.height).data;
  // NOTE(0913vision): An untouched canvas is transparent, even when the
  // decoder reports current data. An opaque black frame is a real picture.
  let painted = false;
  // NOTE(0913vision): Integer weights keep the brightness cutoff exact.
  let brightness = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] !== 0) painted = true;
    brightness +=
      299 * (pixels[i] ?? 0) +
      587 * (pixels[i + 1] ?? 0) +
      114 * (pixels[i + 2] ?? 0);
  }
  return painted
    ? brightness < DARK_THRESHOLD * 1000 * size.width * size.height
    : null;
}

/** The analysis page's own elements and canvas. */
export const pageDom: AnalysisDom = {
  createVideo: () => document.createElement('video'),
  createAudio: () => document.createElement('audio'),
  createImage: () => document.createElement('img'),
  drawThumbnail: drawOnCanvas,
};

function failure(
  reason: AnalysisFailureReason,
  message: string,
): AnalysisReply {
  return {
    ok: false,
    reason,
    message: message.slice(0, MAX_ANALYSIS_MESSAGE_LENGTH),
  };
}

function mediaFailure({error}: HTMLMediaElement): AnalysisReply {
  return failure(
    MEDIA_ERROR_REASONS[error?.code ?? 0] ?? 'decode',
    error?.message ?? '',
  );
}

function settle(target: EventTarget, event: string): Promise<boolean> {
  return new Promise(resolve => {
    const finish = (succeeded: boolean) => (): void => {
      target.removeEventListener(event, onEvent);
      target.removeEventListener('error', onError);
      resolve(succeeded);
    };
    const onEvent = finish(true);
    const onError = finish(false);
    target.addEventListener(event, onEvent);
    target.addEventListener('error', onError);
  });
}

type Facts = Extract<AnalysisReply, {ok: true}>;

function pixelSize(width: number, height: number): PixelSize | null {
  const whole = (pixels: number): boolean =>
    Number.isInteger(pixels) && pixels > 0;
  return whole(width) && whole(height) ? {width, height} : null;
}

function durationOf({duration}: HTMLMediaElement): Pick<Facts, 'duration'> {
  return Number.isFinite(duration) && duration >= 0 ? {duration} : {};
}

function seekFrame(
  video: HTMLVideoElement,
  time: number,
): Promise<'ready' | 'timeout' | 'error'> {
  return new Promise(resolve => {
    const finish = (result: 'ready' | 'timeout' | 'error'): void => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      resolve(result);
    };
    const onError = (): void => finish('error');
    const onSeeked = (): void => finish('ready');
    const timer = setTimeout(() => finish('timeout'), FRAME_TIMEOUT_MS);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}

async function drawFrame(
  draw: () => Thumbnail | null,
  deadline: number,
): Promise<Thumbnail | null> {
  while (performance.now() < deadline) {
    const drawn = draw();
    if (drawn !== null) return drawn;
    await new Promise<void>(resolve => setTimeout(resolve, FRAME_STEP_MS));
  }
  return null;
}

function release(element: HTMLMediaElement): void {
  element.removeAttribute('src');
  element.load();
}

async function analyseVideo(
  {url, thumbnail}: AnalysisJob,
  dom: AnalysisDom,
): Promise<AnalysisReply> {
  const video = dom.createVideo();
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  try {
    const loaded = settle(video, 'loadedmetadata');
    video.src = url;
    if (!(await loaded)) return mediaFailure(video);
    const size = pixelSize(video.videoWidth, video.videoHeight);
    const facts: Facts = {ok: true, ...durationOf(video), ...size};
    if (thumbnail === null || size === null) return facts;
    const duration = facts.duration ?? 0;
    const times = [
      Math.min(THUMBNAIL_FRAME_SECONDS, duration / 2),
      ...LATER_SHARES.map(share => duration * share),
    ];
    const crop = coverCrop(size, thumbnail);
    let drawn: Thumbnail | null = null;
    for (const time of new Set(times)) {
      const deadline = performance.now() + FRAME_TIMEOUT_MS;
      const result = await seekFrame(video, time);
      if (result === 'error') return mediaFailure(video);
      if (result === 'timeout') return facts;
      drawn = await drawFrame(
        () => dom.drawThumbnail(video, crop, thumbnail),
        deadline,
      );
      if (!drawn?.dark) break;
    }
    return drawn === null ? facts : {...facts, thumbnail: drawn.jpeg};
  } finally {
    release(video);
  }
}

async function analyseAudio(
  {url}: AnalysisJob,
  dom: AnalysisDom,
): Promise<AnalysisReply> {
  const audio = dom.createAudio();
  audio.preload = 'metadata';
  try {
    const loaded = settle(audio, 'loadedmetadata');
    audio.src = url;
    if (!(await loaded)) return mediaFailure(audio);
    return {ok: true, ...durationOf(audio)};
  } finally {
    release(audio);
  }
}

async function analyseImage(
  {url, thumbnail}: AnalysisJob,
  dom: AnalysisDom,
): Promise<AnalysisReply> {
  const image = dom.createImage();
  image.crossOrigin = 'anonymous';
  try {
    const loaded = settle(image, 'load');
    image.src = url;
    if (!(await loaded)) {
      return failure('decode', 'The image could not be read');
    }
    const size = pixelSize(image.naturalWidth, image.naturalHeight);
    if (thumbnail === null || size === null) return {ok: true, ...size};
    const drawn = dom.drawThumbnail(
      image,
      coverCrop(size, thumbnail),
      thumbnail,
    );
    return drawn === null
      ? {ok: true, ...size}
      : {ok: true, ...size, thumbnail: drawn.jpeg};
  } finally {
    image.removeAttribute('src');
  }
}

/**
 * Reads one file with Chromium's own decoders, as the output windows play it:
 * the duration of video and audio, the pixel size of video and images, and a
 * thumbnail when the job asks for one. A file the decoders refuse answers why.
 */
export function analyseMedia(
  job: AnalysisJob,
  dom: AnalysisDom = pageDom,
): Promise<AnalysisReply> {
  switch (job.kind) {
    case 'video':
      return analyseVideo(job, dom);
    case 'audio':
      return analyseAudio(job, dom);
    case 'image':
      return analyseImage(job, dom);
  }
}
