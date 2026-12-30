import {useEffect, useEffectEvent, useState} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {
  APP_PROBLEM_LIMITS,
  type AppProblem,
  type AppProblemOf,
} from '@core/schema/app/appProblem';
import {noticeTime} from '@renderer/ui/popups/notices';
import type {NoticeTarget} from './useOutputNotices';
import {
  SKIPPED_FILES_KEY,
  backupCard,
  WAITING_SAVES_KEY,
  BACKUP_FAILED_KEY,
  backupFailedCard,
  controlReloadedCard,
  graphicsRecoveredCard,
  launchFailedCard,
  macroDroppedCard,
  macroMissingTargetCard,
  ndiCard,
  protectionWriteCard,
  playlistFilesMissingCard,
  skippedFilesCard,
  waitingSavesCard,
} from './problemNotices';

function problemGroup(problem: AppProblem): string {
  if (problem.kind === 'protection-write') {
    return `${problem.kind}:${problem.target}`;
  }
  if (problem.kind === 'save-failed' || problem.kind === 'save-recovered') {
    return 'save';
  }
  if (problem.kind === 'backup-failed' || problem.kind === 'backup-recovered') {
    return 'backup';
  }
  return problem.kind;
}

export interface SkippedSelection {
  readonly name: string;
  readonly backup: NonNullable<AppProblemOf<'file-skipped'>['backup']>;
  readonly opened: () => void;
}

/**
 * Shows the cards for the problems main reports: the standing ones listed
 * once (files skipped before the window loaded, files waiting to be saved)
 * and each one pushed later. A skipped file counts once by its id, however
 * often it arrives; every file saved closes the 저장할 수 없음 card; and once
 * a save change has been pushed, the list's older save state is ignored.
 */
export function useProblemNotices(
  api: Pick<LlpApi, 'problems' | 'window'> | undefined,
  target: Pick<NoticeTarget, 'report' | 'dismiss'>,
  openBackup?: (selection: SkippedSelection) => void,
): boolean {
  const [saveFailed, setSaveFailed] = useState(false);
  const show = useEffectEvent(target.report);
  const close = useEffectEvent(target.dismiss);
  useEffect(() => {
    if (api === undefined) return undefined;
    const {problems} = api;
    const skipped = new Map<number, AppProblemOf<'file-skipped'>>();
    let stopped = false;
    const pushed = new Set<string>();
    const handled = new Set<number>();
    const seenScans = new Set<number>();
    const showSkipped = () => {
      const files = [...skipped.values()].sort((a, b) => a.fileId - b.fileId);
      const first = files[0];
      if (!first) {
        close(SKIPPED_FILES_KEY);
        return;
      }
      const {backup, name, fileId} = first;
      if (backup && openBackup) {
        show(
          backupCard(first, files.length, () =>
            openBackup({
              name,
              backup,
              opened: () => {
                if (stopped || !skipped.delete(fileId)) return;
                handled.add(fileId);
                showSkipped();
              },
            }),
          ),
        );
        return;
      }
      const card = skippedFilesCard(
        files.map(file => file.name),
        noticeTime(),
        first.reasonKind,
      );
      if (card) show(card);
    };
    const take = (problem: AppProblem): void => {
      if (stopped) return;
      switch (problem.kind) {
        case 'ndi-runtime-missing':
        case 'ndi-gpu-fallback':
        case 'ndi-failed':
          show(ndiCard(problem.kind));
          return;
        case 'protection-write': {
          const key = problemGroup(problem);
          if (problem.failed) show(protectionWriteCard(key, problem.target));
          else close(key);
          return;
        }
        case 'backup-recovered':
          close(BACKUP_FAILED_KEY);
          return;
        case 'playlist-files-missing':
          if (seenScans.has(problem.revision)) break;
          seenScans.add(problem.revision);
          if (seenScans.size > APP_PROBLEM_LIMITS.listed) {
            const oldest = seenScans.values().next().value;
            if (oldest !== undefined) seenScans.delete(oldest);
          }
          show(playlistFilesMissingCard(problem));
          break;
        case 'macro-missing-target':
          show(macroMissingTargetCard(problem, noticeTime()));
          return;
        case 'macro-dropped':
          show(macroDroppedCard(problem, noticeTime()));
          return;
        case 'save-failed':
          setSaveFailed(true);
          show(
            waitingSavesCard(problem, {
              time: noticeTime(),
              retry: () => problems.retrySaves(),
            }),
          );
          return;
        case 'launch-failed':
          show(
            launchFailedCard(problem, {
              time: noticeTime(),
              openLogs: () => api.window.openLogFolder(),
            }),
          );
          return;
        case 'remote-port-failed':
          show({
            key: 'remote-port-failed',
            kind: 'warning',
            icon: 'warning',
            title: '원격 제어를 켤 수 없습니다.',
            time: noticeTime(),
          });
          return;
        case 'control-reloaded':
          show(controlReloadedCard(noticeTime()));
          return;
        case 'graphics-recovered':
          show(graphicsRecoveredCard(noticeTime()));
          return;
        case 'backup-failed':
          show(backupFailedCard(problem, noticeTime()));
          return;
        case 'save-recovered':
          setSaveFailed(false);
          close(WAITING_SAVES_KEY);
          return;
        case 'file-skipped': {
          if (handled.has(problem.fileId) || skipped.has(problem.fileId)) {
            return;
          }
          if (skipped.size >= APP_PROBLEM_LIMITS.listed) return;
          skipped.set(problem.fileId, problem);
          showSkipped();
          return;
        }
      }
    };
    const fromPush = (problem: AppProblem): void => {
      pushed.add(problemGroup(problem));
      take(problem);
    };
    const fromList = (problem: AppProblem): void => {
      if (
        (problem.kind === 'protection-write' ||
          problemGroup(problem) === 'save' ||
          problemGroup(problem) === 'backup') &&
        pushed.has(problemGroup(problem))
      ) {
        return;
      }
      take(problem);
    };
    const unsubscribe = problems.subscribe(fromPush);
    problems.list().then(
      listed => {
        for (const problem of listed) fromList(problem);
      },
      // NOTE(0913vision): The preload logs a failed or malformed list before
      // it rejects; later pushes still arrive.
      () => undefined,
    );
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [api, openBackup]);
  return saveFailed;
}
