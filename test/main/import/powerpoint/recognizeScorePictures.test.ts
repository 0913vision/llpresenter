import {beforeEach, expect, it, vi} from 'vitest';
import {nativeImage} from 'electron';
import {recognizeScorePictures} from '@main/import/powerpoint/recognizeScorePictures';
import {readWindowsScoreOcr} from '@main/import/powerpoint/windowsScoreOcr';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async () => undefined),
}));
vi.mock('@main/import/slidePictures/temporaryPictures', () => ({
  readBoundedPicture: vi.fn(async () => Buffer.from('picture')),
}));
vi.mock('@main/base/windowsPowerShell', () => ({
  currentWindows: () => ({}),
  windowsPowerShell: () => 'powershell',
}));
vi.mock('@main/import/powerpoint/windowsScoreOcr', () => ({
  readWindowsScoreOcr: vi.fn(),
  bandLyric: (lines: string[]) => lines.join(' '),
}));
vi.mock('electron', () => {
  const pixels = Buffer.alloc(100 * 150 * 4, 255);
  for (const y of [30, 34, 38, 42, 46, 90, 94, 98, 102, 106]) {
    pixels.fill(0, (y * 100 + 5) * 4, (y * 100 + 95) * 4);
  }
  for (const y of [60, 125]) {
    for (let row = y; row < y + 9; row++) {
      pixels.fill(0, (row * 100 + 10) * 4, (row * 100 + 48) * 4);
    }
  }
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
  return {
    nativeImage: {
      createFromBuffer: vi.fn(() => ({
        isEmpty: () => false,
        getSize: () => ({width: 100, height: 150}),
        toBitmap: () => pixels,
        toPNG: () => Buffer.from('whole'),
      })),
      createFromBitmap: vi.fn(
        (_pixels: Buffer, size: {width: number; height: number}) => ({
          resize: (next: {width: number; height: number}) => ({
            getSize: () => next,
            toBitmap: () => Buffer.alloc(next.width * next.height * 4),
          }),
          toPNG: () => Buffer.from(`${size.width}x${size.height}`),
        }),
      ),
    },
  };
});

beforeEach(() => vi.clearAllMocks());

function setup() {
  const jobs = {
    run: vi.fn(async () => [
      {number: 1, pictures: ['picture-1']},
      {number: 2, pictures: ['picture-1']},
      {number: 3, pictures: ['picture-2']},
    ]),
  };
  const request = {
    path: 'deck',
    folder: 'temp',
    numbers: [1, 2, 3],
    signal: new AbortController().signal,
    onSlide: vi.fn(),
  };
  const vision = {
    available: vi.fn(async () => true),
    band: vi.fn(async () => '가나'),
    picture: vi.fn(async () => ['다라', '마바']),
  };
  return {jobs, request, vision};
}

it('caches repeated pictures and uses one whole-picture fallback for failed bands', async () => {
  const {jobs, request, vision} = setup();
  vision.band.mockResolvedValue('');
  const result = await recognizeScorePictures(jobs, request, vision);
  expect(result.lyrics).toEqual(['다라\n마바', '다라\n마바', '다라\n마바']);
  expect(vision.band).toHaveBeenCalledTimes(4);
  expect(vision.picture).toHaveBeenCalledTimes(2);
  expect(readWindowsScoreOcr).not.toHaveBeenCalled();
  expect(request.onSlide.mock.calls).toEqual([[1], [2], [3]]);
  expect(nativeImage.createFromBitmap).toHaveBeenCalled();
});

it('reads the unread bands in one Windows OCR run after a model failure', async () => {
  const {jobs, request, vision} = setup();
  vision.band
    .mockResolvedValueOnce('가나')
    .mockRejectedValueOnce(new Error('offline'));
  vi.mocked(readWindowsScoreOcr).mockResolvedValue({
    available: true,
    bands: [['다라'], ['마바'], ['사아']],
  });
  const result = await recognizeScorePictures(jobs, request, vision);
  expect(result.lyrics).toEqual(['가나\n다라', '가나\n다라', '마바\n사아']);
  expect(vision.band).toHaveBeenCalledTimes(2);
  expect(readWindowsScoreOcr).toHaveBeenCalledOnce();
});
