import {useEffect, useState} from 'react';
import {editSong, useSongDraft} from '@renderer/features/songs/draft';
import type {Song} from '@core/schema/songs/song';
import type {LlpApi} from '@contracts/ipc/api';
import {createServiceItemId, type MediaId} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import type {
  PowerPointImageExportProgress,
  PowerPointImageExportResult,
} from '@core/schema/songs/powerpointImport';
import {
  attachScore,
  blankItem,
  pictureSlide,
  scoreCountNotice,
} from '@core/slides';
import {powerPointFailureCard} from '@renderer/features/songs/import/powerPointFailure';
import {slideMaking} from '@renderer/platform/documents/themes';
import {logFailure} from '@renderer/platform/logFailure';
import {runningWork, type WorkJob} from '@renderer/platform/runningWork';
import type {OpenServiceResult} from '@renderer/session/service/openService';
import {
  revealAddedItem,
  selectAddedItem,
} from '@renderer/session/service/selectAddedItem';
import {insertItems} from '@renderer/session/service/serviceOrderEdits';
import {useShow} from '@renderer/session/show/showStore';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import {
  ImportProgressDialog,
  type ImportProgressDialogState,
} from '@renderer/ui/popups/ImportProgressDialog';

const STORE_FAILED = '그림을 미디어에 저장하지 못했습니다.';
const SERVICE_CHANGED =
  '슬라이드 그림을 가져오지 못했습니다. 가져오는 동안 열린 예배가 바뀌었습니다.';
const INSERT_FAILED = '예배 순서에 넣지 못했습니다.';

/** One item with a slide for each picture. */
function imagesItem(fileName: string, media: readonly MediaId[]): ServiceItem {
  const making = slideMaking();
  return {
    ...blankItem(making),
    name: fileName.replace(/\.[^.]+$/u, ''),
    slides: media.map(id => pictureSlide(making, id)),
  };
}

/** Where the item went: after the row of this title, or at the end (null). */
type Place = string | null;

/**
 * Puts the item after the open one, or at the end when there is none or the
 * order no longer has it, and says where it went.
 */
async function insertAfter(
  item: ServiceItem,
  selected: string | null,
): Promise<{readonly saved: OpenServiceResult; readonly place: Place}> {
  const row = useShow.getState().rows.find(entry => entry.id === selected);
  if (row === undefined) {
    return {saved: await insertItems([item], null), place: null};
  }
  const placed = await insertItems([item], createServiceItemId(row.id));
  return !placed.ok && placed.error.reason === 'not-found'
    ? {saved: await insertItems([item], null), place: null}
    : {saved: placed, place: row.title};
}

/** What the notice says once the item is in the order: what it is and where. */
function addedTitle(name: string, place: Place): string {
  const where =
    place === null
      ? '예배 순서 맨 끝에'
      : place.trim() === ''
        ? '열린 항목 다음에'
        : `‘${place}’ 다음에`;
  return `‘${name}’ 항목을 ${where} 추가했습니다.`;
}

const CANCELLED: Outcome = {
  title: 'PowerPoint 이미지 가져오기를 취소했습니다.',
};
const IMPORT_FAILED = 'PowerPoint 이미지를 가져오지 못했습니다.';
const NOTICE_KEY = 'powerpoint:images';

interface Outcome {
  readonly title: string;
  readonly silent?: boolean;
  readonly meta?: string | undefined;
  readonly warning?: boolean | undefined;
  readonly added?: {readonly id: string; readonly count: number} | undefined;
}

interface ImportJob {
  readonly api: LlpApi;
  readonly serviceId: string | null;
  readonly score?: Song | undefined;
  readonly selected: string | null;
  readonly read: () => Promise<PowerPointImageExportResult>;
  readonly stopped: () => boolean;
  readonly saving: (fileName: string) => void;
  readonly inserting: () => void;
}

function applyScore(
  score: Song,
  media: readonly MediaId[],
  inserting: () => void,
): Outcome {
  const {draft, saving} = useSongDraft.getState();
  if (
    draft?.song !== score ||
    saving ||
    draft.document?.access === 'readOnly'
  ) {
    throw new Error('Song changed');
  }
  const paired = attachScore(slideMaking(), score.slides, media);
  if (paired === null) throw new Error('Slide limit exceeded');
  inserting();
  editSong(song => ({...song, slides: paired.slides}));
  const title = scoreCountNotice(media.length, paired.lyrics);
  return title === undefined ? {title: '', silent: true} : {title};
}

async function importImages(job: ImportJob): Promise<Outcome> {
  const {api, serviceId, selected, read, stopped, saving, inserting, score} =
    job;
  let step: string | undefined;
  try {
    const result = await read();
    if (!result.ok) {
      const failure =
        result.failure === undefined
          ? {title: result.message}
          : powerPointFailureCard(result.failure, 'slides');
      return {...failure, warning: true};
    }
    if (result.value === null) return CANCELLED;
    const {fileName, slides} = result.value;
    try {
      if (stopped()) return CANCELLED;
      saving(fileName);
      step = STORE_FAILED;
      const stored = await api.powerpoint.storeImages({
        paths: slides.map(slide => slide.path),
        ...(score === undefined
          ? {}
          : {title: score.title, score: true as const}),
      });
      if (!stored.ok) throw new Error(stored.message);
      if (stopped()) return CANCELLED;
      if (score !== undefined) {
        step = '가사 슬라이드에 악보를 붙이지 못했습니다.';
        return applyScore(score, stored.value, inserting);
      }
      if (serviceId === null) throw new Error('Service closed');
      step = SERVICE_CHANGED;
      if (useShow.getState().serviceId !== serviceId) {
        throw new Error('Service changed');
      }
      step = INSERT_FAILED;
      inserting();
      const item = imagesItem(fileName, stored.value);
      const {saved, place} = await insertAfter(item, selected);
      if (!saved.ok && saved.error.reason !== 'write-failed') {
        throw new Error(`${saved.error.reason}: ${saved.error.message}`);
      }
      selectAddedItem(serviceId, item.id, useShow.getState().openItemId);
      step = undefined;
      return {
        title: addedTitle(item.name, place),
        added: {id: item.id, count: stored.value.length},
      };
    } finally {
      await Promise.all(
        slides.map(slide => api.powerpoint.release({path: slide.path})),
      );
    }
  } catch (error) {
    api.log.write({
      level: 'warn',
      message: 'PowerPoint images import failed',
      detail: `${step ?? 'after the import'}: ${String(error)}`,
    });
    return {title: IMPORT_FAILED, meta: step, warning: true};
  }
}

interface FlowProps {
  readonly api: LlpApi;
  readonly onDone: () => void;
  readonly score?: boolean | undefined;
  readonly onDismiss?: ((key: string) => void) | undefined;
  readonly onProblem: (notice: Notice) => void;
}

type ShowDialog = (state: ImportProgressDialogState | null) => void;

function startImport(
  {api, onDone, onProblem, score, onDismiss}: FlowProps,
  showDialog: ShowDialog,
): (() => void) | undefined {
  const {serviceId, readOnly, openItemId} = useShow.getState();
  const notice = (
    title: string,
    options: Pick<Notice, 'meta' | 'actions' | 'persistent'> = {},
    kind: Notice['kind'] = 'info',
  ): void =>
    onProblem({
      key: NOTICE_KEY,
      kind,
      icon: kind === 'warning' ? 'warning' : 'fileppt',
      title,
      time: noticeTime(),
      ...options,
    });
  const song = score ? useSongDraft.getState().draft?.song : undefined;
  if (score ? song === undefined : serviceId === null || readOnly) {
    notice(
      '슬라이드 그림을 가져오지 못했습니다.',
      {meta: ['편집할 수 있는 예배를 연 뒤 다시 가져오십시오.']},
      'warning',
    );
    onDone();
    return undefined;
  }

  let disposed = false;
  let cancelled = false;
  let running = true;
  let canCancel = true;
  let inBackground = false;
  let fileName: string | undefined;
  let progress: PowerPointImageExportProgress | undefined;
  let savingImages = false;
  let job: WorkJob | undefined;
  const stopped = (): boolean => disposed || cancelled;
  const cancel = (): void => {
    if (!running || !canCancel || stopped()) return;
    cancelled = true;
    job?.done();
    api.powerpoint.cancelImages().catch(() => undefined);
  };
  const background = (): void => {
    if (inBackground || !running) return;
    inBackground = true;
    job = runningWork.start('powerpointImages');
    showDialog(null);
    showProgress();
  };
  const showProgress = (): void => {
    if (fileName === undefined || stopped()) return;
    const count =
      progress === undefined
        ? undefined
        : `${progress.done} / ${progress.total}`;
    if (inBackground) {
      const title = savingImages
        ? 'PowerPoint 이미지를 추가하고 있습니다.'
        : count === undefined
          ? 'PowerPoint 이미지를 가져오고 있습니다.'
          : `PowerPoint 이미지를 가져오고 있습니다. (${count})`;
      notice(title, {
        persistent: true,
        ...(canCancel
          ? {actions: [{icon: 'x', label: '취소', onSelect: cancel}]}
          : {}),
      });
      return;
    }
    showDialog({
      kind: 'progress',
      fileName,
      label: count === undefined ? '준비 중' : `${count}장`,
      value:
        progress === undefined || progress.total === 0
          ? null
          : (100 * progress.done) / progress.total,
      cancel: canCancel ? cancel : undefined,
      background,
    });
  };

  const stopReading = api.powerpoint.subscribeReading(chosen => {
    fileName = chosen.fileName;
    showProgress();
  });
  const stopProgress = api.powerpoint.subscribeImageProgress(next => {
    progress = next;
    showProgress();
  });
  let listening = true;
  const stopListening = (): void => {
    if (!listening) return;
    listening = false;
    stopReading();
    stopProgress();
  };

  void importImages({
    api,
    serviceId,
    score: song,
    selected: openItemId,
    stopped,
    read: async () => {
      try {
        return await api.powerpoint.images();
      } finally {
        stopListening();
      }
    },
    saving: name => {
      fileName = name;
      savingImages = true;
      showProgress();
    },
    inserting: () => {
      canCancel = false;
      showProgress();
    },
  })
    .then(outcome => {
      running = false;
      if (disposed) return;
      const {title, meta, warning, added, silent} = cancelled
        ? CANCELLED
        : outcome;
      if (warning) job?.fail();
      else job?.done();
      if (silent) {
        onDismiss?.(NOTICE_KEY);
        onDone();
        return;
      }
      if (inBackground || (fileName === undefined && !warning)) {
        const detail =
          added === undefined ? meta : `PowerPoint 이미지 ${added.count}장`;
        notice(
          title,
          {
            ...(detail === undefined ? {} : {meta: [detail]}),
            ...(added === undefined ? {} : {persistent: true}),
          },
          warning ? 'warning' : 'info',
        );
        onDone();
        return;
      }
      showDialog({
        kind: 'result',
        title,
        meta: added === undefined ? meta : `이미지 ${added.count}장`,
        acknowledge: () => {
          onDone();
          if (added !== undefined) revealAddedItem(added.id);
        },
      });
    })
    .catch((error: unknown) => {
      if (disposed) job?.done();
      else job?.fail();
      logFailure(
        api,
        'Could not present the PowerPoint image import result',
        error,
      );
      if (!disposed) onDone();
    });

  return () => {
    if (running) {
      cancel();
      stopListening();
    }
    disposed = true;
    job?.done();
  };
}

/** Imports a complete deck before modifying the service. */
export function PowerPointImagesFlow({
  api,
  onDone,
  onProblem,
  score,
  onDismiss,
}: FlowProps) {
  const [dialog, showDialog] = useState<ImportProgressDialogState | null>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    const timer = setTimeout(() => {
      dispose = startImport(
        {api, onDone, onProblem, score, onDismiss},
        showDialog,
      );
    }, 0);
    return () => {
      clearTimeout(timer);
      dispose?.();
    };
  }, [api, onDone, onProblem, score, onDismiss]);
  return dialog === null ? null : (
    <ImportProgressDialog
      title={score ? '악보 붙이기' : 'PowerPoint 이미지로 가져오기'}
      state={dialog}
    />
  );
}
