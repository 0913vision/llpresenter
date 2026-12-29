import {useEffect, useState} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {logFailure} from '@renderer/platform/logFailure';
import {runningWork, type WorkJob} from '@renderer/platform/runningWork';
import {
  ImportProgressDialog,
  type ImportProgressDialogState,
} from '@renderer/ui/popups/ImportProgressDialog';
import {
  noticeTime,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';
import {requestLeaveSong} from '../draft';
import {openPowerPointSong} from './powerPointSong';
import {songImportNotice} from './songImportNotice';

const TITLE = '곡 불러오기';
const LOADING = '곡을 불러오고 있습니다.';
const FAILED = 'PowerPoint 파일을 가져올 수 없습니다.';
const PROGRESS_KEY = 'powerpoint:read';

function readFailure(message: string): string {
  if (message.includes('PowerPoint가 응답하지 않습니다.')) {
    return 'PowerPoint가 응답하지 않으므로 파일을 가져올 수 없습니다.';
  }
  if (message.includes('PowerPoint를 사용할 수')) {
    return 'PowerPoint를 사용할 수 없으므로 파일을 가져올 수 없습니다.';
  }
  if (message.includes('다른 PowerPoint 파일을 읽는 중입니다.')) {
    return '다른 PowerPoint 파일을 읽는 중이므로 PowerPoint 파일을 읽을 수 없습니다.';
  }
  if (message.startsWith('4:3 슬라이드')) {
    return '4:3 슬라이드는 가져올 수 없습니다.';
  }
  return message;
}

interface FlowProps {
  readonly api: LlpApi;
  readonly onDone: () => void;
  readonly onProblem: (notice: Notice) => void;
  readonly onDismiss: (key: string) => void;
}

type ShowDialog = (state: ImportProgressDialogState | null) => void;

function startImport(
  {api, onDone, onProblem, onDismiss}: FlowProps,
  showDialog: ShowDialog,
): () => void {
  let active = true;
  let running = true;
  let cancelled = false;
  let inBackground = false;
  let exporting = false;
  let released = false;
  let fileName: string | undefined;
  let count: string | undefined;
  let value: number | null = null;
  let job: WorkJob | undefined;
  const stillRunning = (): boolean => active && !cancelled;

  const releaseRead = async (): Promise<void> => {
    if (released || fileName === undefined) return;
    released = true;
    await api.powerpoint
      .cancelRead()
      .catch((cause: unknown) =>
        logFailure(api, 'Could not release the PowerPoint source', cause),
      );
  };
  const cancel = (): void => {
    if (!running || cancelled) return;
    cancelled = true;
    job?.done();
    if (exporting) {
      api.powerpoint
        .cancelImages()
        .catch((cause: unknown) =>
          logFailure(
            api,
            'Could not cancel the export of PowerPoint backgrounds',
            cause,
          ),
        );
    }
    releaseRead().catch((cause: unknown) =>
      logFailure(api, 'Could not cancel the PowerPoint read', cause),
    );
    if (inBackground) onDismiss(PROGRESS_KEY);
    if (active) showDialog(null);
  };
  const background = (): void => {
    if (inBackground || !running || cancelled) return;
    inBackground = true;
    job = runningWork.start('powerpoint');
    showDialog(null);
    showProgress();
  };
  const showProgress = (): void => {
    if (!active || cancelled || fileName === undefined) return;
    if (inBackground) {
      onProblem({
        key: PROGRESS_KEY,
        kind: 'info',
        icon: 'fileppt',
        title: LOADING,
        meta: count === undefined ? [fileName] : [fileName, count],
        time: noticeTime(),
        persistent: true,
        actions: [{icon: 'x', label: '취소', onSelect: cancel}],
      });
      return;
    }
    showDialog({
      kind: 'progress',
      fileName,
      value,
      label: count ?? '준비 중',
      cancel,
      background,
    });
  };
  const failed = (title: string): void => {
    if (inBackground) {
      job?.fail();
      onProblem(warningNotice(PROGRESS_KEY, title));
      onDone();
      return;
    }
    showDialog({kind: 'result', title, meta: undefined, acknowledge: onDone});
  };

  const read = async () => {
    const stop = api.powerpoint.subscribeReading(chosen => {
      fileName = chosen.fileName;
      showProgress();
    });
    try {
      return await api.powerpoint.read();
    } finally {
      stop();
    }
  };
  const run = async (): Promise<void> => {
    const result = await read();
    if (!active || cancelled) return;
    if (!result.ok) {
      running = false;
      failed(readFailure(result.message));
      return;
    }
    const source = result.value;
    if (source === null) return;
    fileName = source.fileName;
    showDialog(null);
    if (inBackground) onDismiss(PROGRESS_KEY);
    const mayLeave = await new Promise<boolean>(resolve =>
      requestLeaveSong(
        () => resolve(true),
        () => resolve(false),
      ),
    );
    if (!mayLeave || !stillRunning()) return;
    exporting = true;
    showProgress();
    const song = await openPowerPointSong(api, source, {
      active: stillRunning,
      progress: (done, total) => {
        count = `${done} / ${total}장`;
        value = (100 * done) / total;
        showProgress();
      },
    });
    if (song === null) return;
    showDialog(null);
    if (inBackground) onDismiss(PROGRESS_KEY);
    onProblem(songImportNotice(song.title, 'fileppt'));
    if (song.warning !== undefined) {
      const [title, reason] = song.warning;
      onProblem(
        warningNotice(
          'powerpoint:backgrounds',
          title,
          reason === undefined ? [] : [reason],
        ),
      );
      job?.fail();
    }
  };

  void run()
    .catch((cause: unknown) => {
      logFailure(api, 'Could not import the PowerPoint song', cause);
      if (!active || cancelled) return;
      running = false;
      failed(FAILED);
    })
    .finally(async () => {
      exporting = false;
      job?.done();
      await releaseRead();
      if (active && running) onDone();
      running = false;
    });

  return () => {
    active = false;
    cancel();
  };
}

/** Imports a PowerPoint song in the foreground or from a background notice. */
export function PowerPointImportFlow({
  api,
  onDone,
  onProblem,
  onDismiss,
}: FlowProps) {
  const [dialog, showDialog] = useState<ImportProgressDialogState | null>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    const timer = setTimeout(() => {
      dispose = startImport({api, onDone, onProblem, onDismiss}, showDialog);
    }, 0);
    return () => {
      clearTimeout(timer);
      dispose?.();
    };
  }, [api, onDone, onProblem, onDismiss]);
  return dialog === null ? null : (
    <ImportProgressDialog title={TITLE} state={dialog} />
  );
}
