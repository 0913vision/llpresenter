import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
  MAX_ANALYSIS_MESSAGE_LENGTH,
  type AnalysisJob,
} from '@core/schema/media/mediaAnalysis';
import {
  FRAME_STEP_MS,
  FRAME_TIMEOUT_MS,
  THUMBNAIL_FRAME_SECONDS,
  analyseMedia,
  drawOnCanvas,
  type AnalysisDom,
} from '@renderer/analysis/analyseMedia';

const THUMBNAIL = 'data:image/jpeg;base64,AAAA';
const SIZE = {width: 320, height: 180};
const URL = 'llp-media://analysis/invented';

const seeks: number[] = [];

beforeEach(() => {
  seeks.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockReturnValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'set').mockImplementation(
    (value: number) => {
      seeks.push(value);
    },
  );
});

function define(target: object, values: Readonly<Record<string, unknown>>) {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(target, key, {value});
  }
}

function mockDom() {
  const videos: HTMLVideoElement[] = [];
  const audios: HTMLAudioElement[] = [];
  const images: HTMLImageElement[] = [];
  const drawThumbnail = vi.fn<AnalysisDom['drawThumbnail']>(() => ({
    jpeg: THUMBNAIL,
    dark: false,
  }));
  const dom: AnalysisDom = {
    createVideo: () => {
      const video = document.createElement('video');
      videos.push(video);
      return video;
    },
    createAudio: () => {
      const audio = document.createElement('audio');
      audios.push(audio);
      return audio;
    },
    createImage: () => {
      const image = document.createElement('img');
      images.push(image);
      return image;
    },
    drawThumbnail,
  };
  return {dom, videos, audios, images, drawThumbnail};
}

function job(kind: AnalysisJob['kind'], thumbnail = true): AnalysisJob {
  return {url: URL, kind, thumbnail: thumbnail ? SIZE : null};
}

function fire(target: EventTarget | undefined, event: string): void {
  target?.dispatchEvent(new Event(event));
}

describe('media analysis page', () => {
  it('reads a video and draws its thumbnail one second in', async () => {
    const {dom, videos, drawThumbnail} = mockDom();
    const reply = analyseMedia(job('video'), dom);
    const video = videos[0];
    expect(video?.getAttribute('src')).toBe(URL);
    expect(video?.crossOrigin).toBe('anonymous');
    define(video ?? {}, {duration: 12, videoWidth: 1920, videoHeight: 1080});
    fire(video, 'loadedmetadata');
    await vi.waitFor(() => expect(seeks).toEqual([THUMBNAIL_FRAME_SECONDS]));
    fire(video, 'seeked');

    expect(await reply).toEqual({
      ok: true,
      duration: 12,
      width: 1920,
      height: 1080,
      thumbnail: THUMBNAIL,
    });
    expect(drawThumbnail).toHaveBeenCalledExactlyOnceWith(
      video,
      {x: 0, y: 0, width: 1920, height: 1080},
      SIZE,
    );
    expect(video?.hasAttribute('src')).toBe(false);
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
  });

  it('waits for a painted frame after seeked without seeking again', async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const {dom, videos, drawThumbnail} = mockDom();
    drawThumbnail.mockReturnValueOnce(null).mockReturnValueOnce(null);
    const reply = analyseMedia(job('video'), dom);
    define(videos[0] ?? {}, {duration: 10, videoWidth: 640, videoHeight: 360});
    fire(videos[0], 'loadedmetadata');
    await Promise.resolve();
    fire(videos[0], 'seeked');
    await vi.advanceTimersByTimeAsync(FRAME_STEP_MS * 2);
    expect(await reply).toMatchObject({thumbnail: THUMBNAIL});
    expect(drawThumbnail).toHaveBeenCalledTimes(3);
    expect(seeks).toEqual([1]);
  });

  it('returns only facts when the sought frame never arrives', async () => {
    vi.useFakeTimers();
    try {
      const {dom, videos, drawThumbnail} = mockDom();
      drawThumbnail.mockReturnValue(null);
      const reply = analyseMedia(job('video'), dom);
      define(videos[0] ?? {}, {
        duration: 10,
        videoWidth: 640,
        videoHeight: 360,
      });
      fire(videos[0], 'loadedmetadata');
      await Promise.resolve();
      fire(videos[0], 'seeked');
      await vi.advanceTimersByTimeAsync(FRAME_TIMEOUT_MS);
      expect(await reply).toEqual({
        ok: true,
        duration: 10,
        width: 640,
        height: 360,
      });
      expect(drawThumbnail).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['the first bright frame', [1, 6]],
    ['the last frame when all are dark', [1, 6, 8]],
  ] as const)('keeps %s after a dark opening', async (_name, times) => {
    const {dom, videos, drawThumbnail} = mockDom();
    drawThumbnail.mockImplementation(() => ({
      jpeg: `frame-${seeks.length}`,
      dark: seeks.length === 1 || times.length === 3,
    }));
    const reply = analyseMedia(job('video'), dom);
    define(videos[0] ?? {}, {duration: 10, videoWidth: 640, videoHeight: 360});
    fire(videos[0], 'loadedmetadata');
    for (const time of times) {
      await Promise.resolve();
      expect(seeks.at(-1)).toBe(time);
      fire(videos[0], 'seeked');
      await Promise.resolve();
    }
    expect(await reply).toMatchObject({thumbnail: `frame-${times.length}`});
    expect(seeks).toEqual(times);
  });

  it('takes a short video thumbnail half way through', async () => {
    const {dom, videos} = mockDom();
    const reply = analyseMedia(job('video'), dom);
    define(videos[0] ?? {}, {duration: 1, videoWidth: 640, videoHeight: 360});
    fire(videos[0], 'loadedmetadata');
    await vi.waitFor(() => expect(seeks).toEqual([0.5]));
    fire(videos[0], 'seeked');
    expect(await reply).toMatchObject({ok: true, duration: 1});
  });

  it('answers a video without a picture or a known length without seeking', async () => {
    const {dom, videos, drawThumbnail} = mockDom();
    const reply = analyseMedia(job('video'), dom);
    define(videos[0] ?? {}, {
      duration: Number.POSITIVE_INFINITY,
      videoWidth: 0,
      videoHeight: 0,
    });
    fire(videos[0], 'loadedmetadata');
    expect(await reply).toEqual({ok: true});
    expect(seeks).toEqual([]);
    expect(drawThumbnail).not.toHaveBeenCalled();
  });

  it('skips the thumbnail when the job asks for none', async () => {
    const {dom, videos, drawThumbnail} = mockDom();
    const reply = analyseMedia(job('video', false), dom);
    define(videos[0] ?? {}, {duration: 3, videoWidth: 640, videoHeight: 360});
    fire(videos[0], 'loadedmetadata');
    expect(await reply).toEqual({
      ok: true,
      duration: 3,
      width: 640,
      height: 360,
    });
    expect(drawThumbnail).not.toHaveBeenCalled();
  });

  it('answers the decoder error of a video it cannot read, cut to the cap', async () => {
    const {dom, videos} = mockDom();
    const reply = analyseMedia(job('video'), dom);
    const message = 'x'.repeat(MAX_ANALYSIS_MESSAGE_LENGTH + 10);
    define(videos[0] ?? {}, {error: {code: 4, message}});
    fire(videos[0], 'error');
    expect(await reply).toEqual({
      ok: false,
      reason: 'unsupported',
      message: message.slice(0, MAX_ANALYSIS_MESSAGE_LENGTH),
    });
    expect(videos[0]?.hasAttribute('src')).toBe(false);
  });

  it('answers a failed seek as the decoder error', async () => {
    const {dom, videos} = mockDom();
    const reply = analyseMedia(job('video'), dom);
    define(videos[0] ?? {}, {duration: 5, videoWidth: 640, videoHeight: 360});
    fire(videos[0], 'loadedmetadata');
    await vi.waitFor(() => expect(seeks).toHaveLength(1));
    define(videos[0] ?? {}, {error: {code: 3, message: 'Invented'}});
    fire(videos[0], 'error');
    expect(await reply).toEqual({
      ok: false,
      reason: 'decode',
      message: 'Invented',
    });
  });

  it('reads the duration of audio', async () => {
    const {dom, audios} = mockDom();
    const reply = analyseMedia(job('audio'), dom);
    define(audios[0] ?? {}, {duration: 200});
    fire(audios[0], 'loadedmetadata');
    expect(await reply).toEqual({ok: true, duration: 200});
    expect(audios[0]?.hasAttribute('src')).toBe(false);
  });

  it('reads an image and draws the middle of it', async () => {
    const {dom, images, drawThumbnail} = mockDom();
    const reply = analyseMedia(job('image'), dom);
    define(images[0] ?? {}, {naturalWidth: 400, naturalHeight: 300});
    fire(images[0], 'load');
    expect(await reply).toEqual({
      ok: true,
      width: 400,
      height: 300,
      thumbnail: THUMBNAIL,
    });
    expect(drawThumbnail).toHaveBeenCalledWith(
      images[0],
      {x: 0, y: 37.5, width: 400, height: 225},
      SIZE,
    );
    expect(images[0]?.hasAttribute('src')).toBe(false);
  });

  it('answers an image it cannot decode', async () => {
    const {dom, images} = mockDom();
    const reply = analyseMedia(job('image'), dom);
    fire(images[0], 'error');
    expect(await reply).toMatchObject({ok: false, reason: 'decode'});
  });
});

describe('thumbnail drawing', () => {
  it.each([
    [0, true],
    [15, true],
    [16, false],
  ] as const)(
    'checks the brightness of the drawn video at %i',
    (value, dark) => {
      const context = {
        drawImage: vi.fn(),
        getImageData: () => ({
          data: Uint8ClampedArray.of(value, value, value, 255),
        }),
      };
      const prototype = HTMLCanvasElement.prototype;
      const original = prototype.getContext;
      Object.defineProperty(prototype, 'getContext', {value: () => context});
      onTestFinished(() => {
        prototype.getContext = original;
      });
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
        THUMBNAIL,
      );
      const size = {width: 1, height: 1};
      expect(
        drawOnCanvas(
          document.createElement('video'),
          {x: 0, y: 0, ...size},
          size,
        ),
      ).toEqual({jpeg: THUMBNAIL, dark});
    },
  );

  it('discards an unpainted canvas before encoding', () => {
    const prototype = HTMLCanvasElement.prototype;
    const original = prototype.getContext;
    Object.defineProperty(prototype, 'getContext', {
      value: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({data: Uint8ClampedArray.of(0, 0, 0, 0)}),
      }),
    });
    onTestFinished(() => {
      prototype.getContext = original;
    });
    const encode = vi.spyOn(prototype, 'toDataURL');
    const size = {width: 1, height: 1};
    expect(
      drawOnCanvas(
        document.createElement('video'),
        {x: 0, y: 0, ...size},
        size,
      ),
    ).toBeNull();
    expect(encode).not.toHaveBeenCalled();
  });

  it('draws nothing when the canvas has no 2D context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(
      drawOnCanvas(
        document.createElement('img'),
        {x: 0, y: 0, width: 1, height: 1},
        SIZE,
      ),
    ).toBeNull();
  });
});
