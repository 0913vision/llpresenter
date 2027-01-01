import {mainStall} from '../../base/mainStall';
import {powerpointEndpoints} from '@contracts/ipc/powerpoint';
import type {
  PowerPointOwnedImagesRequest,
  PowerPointOwnedImagesResult,
} from '@core/schema/songs/powerpointImport';
import {IpcHost, pushToWindow, type Caller} from '../../base/ipcHost';
import type {Logger} from '../../base/log';
import {PowerPointExports, type ExportListener} from './powerpointExports';
import {
  choosePowerPointFile,
  chooseScoreFiles,
  type FileChooserOptions,
} from './powerpointFile';
import {
  PowerPointImagesJob,
  type PowerPointImagesJobOptions,
} from './powerpointImages';
import {fileStartedPowerPoint} from './powerpointProcess';
import {
  recognizeScorePictures,
  type ScoreVision,
} from './recognizeScorePictures';
import {PowerPointJobs} from '../pptx/powerpointJob';
import {PowerPointReader} from './powerpointReader';
import {PowerPointTurns} from './powerpointTurns';
import {
  storeBackgrounds,
  storeSlidePictures,
  type PictureStore,
} from '../slidePictures/storePictures';
import {TemporaryPictures} from '../slidePictures/temporaryPictures';

/**
 * What the PowerPoint import registers with: the file chooser options, the
 * media store where pictures go (or `null` while there is none), and the log.
 */
export interface PowerPointImportRegistration extends FileChooserOptions {
  readonly vision?: ScoreVision;
  readonly media?: Promise<PictureStore | null>;
  readonly log: Logger;
  /**
   * The file that keeps the PowerPoint this app started, so one left behind
   * is ended even after the app starts again. Without it, only while the app
   * runs.
   */
  readonly startedFile?: string;
}

/** The jobs' processes and the PowerPoint they started, shared by every job. */
function imagesJobOptions({
  startedFile,
}: PowerPointImportRegistration): PowerPointImagesJobOptions {
  return startedFile === undefined
    ? {}
    : {started: fileStartedPowerPoint(startedFile)};
}

const NOT_STORED: PowerPointOwnedImagesResult = {
  ok: false,
  message: 'PowerPoint 이미지를 가져올 수 없습니다.',
};

async function storePictures(
  {paths, title}: PowerPointOwnedImagesRequest,
  media: PictureStore,
  log: Logger,
): Promise<PowerPointOwnedImagesResult> {
  try {
    const ids =
      title === undefined
        ? await storeSlidePictures(media, paths)
        : await storeBackgrounds(media, paths, title);
    return {ok: true, value: [...ids]};
  } catch (error) {
    log.warn('could not store PowerPoint pictures', error);
    return NOT_STORED;
  }
}

/**
 * Answers the calls that bring in PowerPoint files: reading one, drawing its
 * slides or their backgrounds, and storing the pictures.
 *
 * @returns A function that stops answering and removes the pictures.
 */
export function registerPowerPointImport(
  context: PowerPointImportRegistration,
  jobs: Pick<PowerPointJobs, 'run' | 'dispose'> &
    Partial<Pick<PowerPointJobs, 'cancel'>> = new PowerPointJobs(),
  images: Pick<PowerPointImagesJob, 'run' | 'cancel'> & {
    readonly converter?: Pick<PowerPointImagesJob, 'run' | 'cancel'>;
  } = new PowerPointImagesJob(imagesJobOptions(context)),
): () => void {
  const {log} = context;
  const ipc = new IpcHost(log);
  const pictures = new TemporaryPictures(log);
  const options = {
    choose: () => choosePowerPointFile(context),
    jobs,
    images,
    converter:
      images.converter ?? new PowerPointImagesJob(imagesJobOptions(context)),
    recognizeScore: async (
      request: Parameters<typeof recognizeScorePictures>[1],
    ) => {
      const cancel = (): void => jobs.cancel?.('scorePictures');
      request.signal.addEventListener('abort', cancel, {once: true});
      const release = context.vision?.hold?.();
      try {
        return await recognizeScorePictures(jobs, request, context.vision);
      } finally {
        release?.();
        request.signal.removeEventListener('abort', cancel);
      }
    },
    turns: new PowerPointTurns(),
    pictures,
    log,
  };
  const reader = new PowerPointReader(options);
  const exports = new PowerPointExports(options);
  let disposed = false;
  const isDisposed = (): boolean => disposed;
  const listenerOf = ({contents}: Caller): ExportListener => ({
    isClosed: () => contents.isDestroyed(),
    report: value => {
      pushToWindow(contents, powerpointEndpoints.imageProgress, {value, log});
    },
  });
  const reportFile =
    ({contents}: Caller) =>
    (fileName: string): void => {
      const value = {fileName};
      pushToWindow(contents, powerpointEndpoints.reading, {value, log});
    };
  ipc.query(powerpointEndpoints.read, caller =>
    reader.read(reportFile(caller)),
  );
  ipc.query(powerpointEndpoints.cancelRead, () => reader.cancel());
  ipc.query(powerpointEndpoints.images, caller =>
    exports.slides(listenerOf(caller), reportFile(caller)),
  );
  let scores: string[] = [];
  ipc.query(powerpointEndpoints.pickScores, async () => {
    const finish = mainStall.busy('powerpoint');
    try {
      scores = [...(await chooseScoreFiles(context))];
      return scores.length;
    } finally {
      finish();
    }
  });
  ipc.query(powerpointEndpoints.nextScore, caller => {
    const path = scores.shift();
    return path === undefined
      ? {ok: true as const, value: null}
      : exports.slides(listenerOf(caller), reportFile(caller), path);
  });
  ipc.query(powerpointEndpoints.cancelImages, () => {
    scores = [];
    return exports.cancel();
  });
  ipc.request(powerpointEndpoints.backgrounds, ({indices}, caller) =>
    exports.backgrounds(() => reader.current, indices, listenerOf(caller)),
  );
  ipc.request(powerpointEndpoints.previewImage, ({path}) =>
    pictures.read(path),
  );
  ipc.request(powerpointEndpoints.release, ({path}) => pictures.release(path));
  ipc.request(powerpointEndpoints.storeImages, async request => {
    const finish = mainStall.busy('powerpoint');
    try {
      const {paths} = request;
      if (
        new Set(paths).size !== paths.length ||
        !paths.every(path => pictures.has(path))
      ) {
        return NOT_STORED;
      }
      const media = await context.media;
      if (!media || isDisposed()) {
        return {ok: false, message: '미디어 저장소를 사용할 수 없습니다.'};
      }
      return await storePictures(request, media, log);
    } finally {
      finish();
    }
  });
  return () => {
    if (disposed) return;
    disposed = true;
    ipc.close();
    exports.dispose();
    reader.dispose();
    jobs.dispose();
    pictures.dispose();
  };
}
