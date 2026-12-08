import {useEffect} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {followLatest} from '@core/common/followLatest';
import type {MediaId} from '@core/schema/common/ids';
import type {
  YoutubeState,
  YoutubeWorkKind,
} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';
import {
  runningWork,
  type WorkJob,
  type WorkKind,
} from '@renderer/platform/runningWork';

const YOUTUBE_WORK: readonly YoutubeWorkKind[] = [
  'broadcastSetup',
  'broadcastStart',
  'broadcastStop',
  'studioSignIn',
  'signIn',
];

function followYoutube(api: LlpApi): () => void {
  const jobs = new Map<YoutubeWorkKind, {id: number; job: WorkJob}>();
  function apply(state: YoutubeState): void {
    for (const kind of YOUTUBE_WORK) {
      const next = state.work?.[kind];
      if (next === undefined) continue;
      let current = jobs.get(kind);
      if (current?.id !== next.id) {
        current?.job.done();
        current = {id: next.id, job: runningWork.start(kind)};
        jobs.set(kind, current);
      }
      if (next.phase === 'done') current.job.done();
      if (next.phase === 'failed') current.job.fail();
    }
  }
  const stop = followLatest(
    {read: api.youtube.state, subscribe: api.youtube.subscribe},
    {
      apply,
      failed: error => logFailure(api, 'Could not follow YouTube work', error),
    },
  );
  return () => {
    stop();
    for (const {job} of jobs.values()) job.done();
  };
}

function followMediaWork(api: LlpApi): () => void {
  const imports = new Map<MediaId, WorkJob>();
  const thumbnails = new Map<MediaId, WorkJob>();
  const keep = (
    jobs: Map<MediaId, WorkJob>,
    id: MediaId,
    kind: WorkKind,
  ): void => {
    if (!jobs.has(id)) {
      jobs.set(id, runningWork.start(kind));
    }
  };
  const finish = (
    jobs: Map<MediaId, WorkJob>,
    id: MediaId,
    failed: boolean,
  ): void => {
    const job = jobs.get(id);
    if (failed) job?.fail();
    else job?.done();
    jobs.delete(id);
  };
  const stopImports = api.media.subscribeImports(({mediaId, phase}) => {
    switch (phase) {
      case 'queued':
      case 'copying':
      case 'analysing':
        keep(imports, mediaId, 'media');
        break;
      case 'complete':
      case 'cancelled':
      case 'failed':
        finish(imports, mediaId, phase === 'failed');
        break;
    }
  });
  const stopThumbnails = api.media.subscribeThumbnailWork(
    ({mediaId, phase}) => {
      if (phase === 'running') keep(thumbnails, mediaId, 'thumbnail');
      else finish(thumbnails, mediaId, phase === 'failed');
    },
  );
  return () => {
    stopImports();
    stopThumbnails();
    for (const job of imports.values()) job.done();
    for (const job of thumbnails.values()) job.done();
  };
}

function followLibraryScan(api: LlpApi): () => void {
  let active = true;
  const job = runningWork.start('library');
  void api.library
    .scan()
    .then(result => {
      if (!active) return;
      if (result === 'failed') job.fail();
      else job.done();
    })
    .catch((error: unknown) => {
      if (!active) return;
      logFailure(api, 'Could not follow the library scan', error);
      job.fail();
    });
  return () => {
    active = false;
    job.done();
  };
}

/** Subscribes in the control window for the lifetime of its session. */
export function useRunningWork(api: LlpApi | undefined): void {
  useEffect(() => {
    if (api === undefined) return undefined;
    const stopYoutube = followYoutube(api);
    const stopMedia = followMediaWork(api);
    const stopLibrary = followLibraryScan(api);
    return () => {
      stopYoutube();
      stopMedia();
      stopLibrary();
    };
  }, [api]);
}
