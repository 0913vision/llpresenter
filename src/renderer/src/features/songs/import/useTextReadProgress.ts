import {useCallback, useEffect, useRef, useState} from 'react';
import type {TextImportApi} from '@contracts/ipc/textImport';
import {runningWork, type WorkJob} from '@renderer/platform/runningWork';
import type {ImportProgressDialogState} from '@renderer/ui/popups/ImportProgressDialog';
import {BUSY_MARK_DELAY} from '@renderer/ui/tiles/BusyMark';

/** Shows progress after a source starts reading and tracks background reads. */
export function useTextReadProgress(api: TextImportApi) {
  const [dialog, setDialog] = useState<ImportProgressDialogState | null>(null);
  const [inBackground, setInBackground] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const job = useRef<WorkJob>(undefined);
  const finish = useCallback((failed: boolean): void => {
    clearTimeout(timer.current);
    if (failed) job.current?.fail();
    else job.current?.done();
    job.current = undefined;
    setDialog(null);
    setInBackground(false);
  }, []);
  useEffect(() => {
    const stop = api.subscribeReading(fileName => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setDialog({
          kind: 'progress',
          fileName: fileName ?? '클립보드 텍스트',
          label: '텍스트 가져오기 중',
          value: null,
          cancel: undefined,
          background: () => {
            job.current ??= runningWork.start('textImport');
            setInBackground(true);
            setDialog(null);
          },
        });
      }, BUSY_MARK_DELAY);
    });
    return () => {
      stop();
      clearTimeout(timer.current);
      job.current?.done();
      job.current = undefined;
    };
  }, [api]);
  return {dialog, finish, suspended: dialog !== null || inBackground};
}
