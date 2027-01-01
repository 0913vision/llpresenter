import {songWords} from '@core/songs';
import {backupAction} from '@renderer/platform/backupAction';
import {macroTargetText} from '@renderer/platform/macroTargetText';
import {ioFailureText, launchTaskName} from '@core/app';
import type {IoFailureKind} from '@core/common/ioFailure';
import type {AppProblemOf} from '@core/schema/app/appProblem';
import {
  noticeTime,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';

/** One card stands for every data file skipped so far. */
export const SKIPPED_FILES_KEY = 'file-skipped';

/** One card stands for every file that waits to be saved. */
export const WAITING_SAVES_KEY = 'save-failed';

/** One card stands for the launch backup that failed. */
export const BACKUP_FAILED_KEY = 'backup-failed';

/** One card stands for the control window that loaded again. */
export const CONTROL_RELOADED_KEY = 'control-reloaded';

/** One card stands for the launch that did not end well. */
export const LAUNCH_FAILED_KEY = 'launch-failed';

const UNNAMED_MACRO = '이름 없는 매크로';

export function backupCard(
  first: AppProblemOf<'file-skipped'>,
  count: number,
  open: () => void,
): Notice {
  const kind = first.backup?.kind;
  const object =
    kind === 'theme'
      ? '테마를'
      : kind === 'service'
        ? '예배를'
        : songWords(kind === 'score' ? true : undefined).object;
  return {
    key: SKIPPED_FILES_KEY,
    kind: 'warning',
    icon: 'filex',
    title: `‘${first.name}’ ${object} 읽을 수 없습니다.`,
    time: noticeTime(),
    ...(first.reasonKind
      ? {detail: ioFailureText(first.reasonKind, 'read')}
      : {}),
    ...(count > 1 ? {meta: [`외 ${count - 1}개`]} : {}),
    actions: [{...backupAction, onSelect: open}],
  };
}

/**
 * The card for the skipped files, in the order they came:
 * the first name, and how many more there are (spec 08, "File can't be
 * read"). Gives nothing when no file was skipped.
 */
export function skippedFilesCard(
  names: readonly string[],
  time: string,
  reasonKind?: IoFailureKind,
): Notice | null {
  const [first] = names;
  if (first === undefined) return null;
  return {
    key: SKIPPED_FILES_KEY,
    kind: 'warning',
    icon: 'filex',
    title:
      names.length === 1
        ? '파일을 읽을 수 없습니다.'
        : '일부 파일을 읽을 수 없습니다.',
    time,
    ...(reasonKind === undefined
      ? {}
      : {detail: ioFailureText(reasonKind, 'read')}),
    meta: [nameWithMore(first, names.length), '건너뜀'],
  };
}

function nameWithMore(name: string, count: number): string {
  return count <= 1 ? name : `${name} 외 ${count - 1}개`;
}

export function playlistFilesMissingCard({
  playlists,
  total,
  revision,
}: AppProblemOf<'playlist-files-missing'>): Notice {
  const meta = playlists.map(
    ({name, first, count}) =>
      `‘${name || '이름 없는 재생목록'}’ ${nameWithMore(first || '이름 없는 항목', count)}`,
  );
  if (total > playlists.length) {
    meta.push(`외 재생목록 ${total - playlists.length}개`);
  }
  return warningNotice(
    `playlist-files-missing:${revision}`,
    '파일이 없어 재생목록에서 항목을 뺐습니다.',
    meta,
  );
}

/**
 * The 저장할 수 없음 card for the files that wait in memory: the oldest one's
 * name and how many more, with 다시 시도 (spec 02, "Save failures").
 */
export function waitingSavesCard(
  {name, count, reasonKind}: AppProblemOf<'save-failed'>,
  {time, retry}: {readonly time: string; readonly retry: () => void},
): Notice {
  return {
    key: WAITING_SAVES_KEY,
    kind: 'warning',
    icon: 'warning',
    title: '변경 내용을 저장할 수 없습니다.',
    time,
    ...(reasonKind === undefined
      ? {}
      : {detail: ioFailureText(reasonKind, 'write')}),
    meta: [nameWithMore(name, count)],
    actions: [{icon: 'refresh', label: '다시 시도', onSelect: retry}],
  };
}

/**
 * The warning for a macro dispatch that was dropped whole (spec 08);
 * the same 매크로 again replaces its card.
 */
export function macroDroppedCard(
  {macroId, name}: AppProblemOf<'macro-dropped'>,
  time: string,
): Notice {
  return {
    key: `macro-dropped:${macroId}`,
    kind: 'warning',
    icon: 'macro',
    title: '매크로를 적용할 수 없습니다.',
    time,
    meta: [name === '' ? UNNAMED_MACRO : name],
  };
}

/**
 * The 백업 위치를 쓸 수 없습니다 card for a launch backup that failed (spec 08);
 * the detail names the folder and says nothing was backed up.
 */
export function backupFailedCard(
  {name, reasonKind}: AppProblemOf<'backup-failed'>,
  time: string,
): Notice {
  return {
    key: BACKUP_FAILED_KEY,
    kind: 'warning',
    icon: 'warning',
    title: '백업 위치를 쓸 수 없습니다.',
    time,
    ...(reasonKind === undefined
      ? {}
      : {detail: ioFailureText(reasonKind, 'write')}),
    meta: [name, '백업 안 함'],
  };
}

/**
 * Reports when the control window loads again after a renderer crash (spec 08).
 */
export function controlReloadedCard(time: string): Notice {
  return {
    key: CONTROL_RELOADED_KEY,
    kind: 'info',
    icon: 'refresh',
    title: '제어 창을 다시 불러왔습니다.',
    time,
    meta: ['출력은 그대로'],
  };
}

/**
 * The warning for a launch in which tasks failed or did not end in
 * time, with what they prepare.
 */
export function launchFailedCard(
  {tasks}: AppProblemOf<'launch-failed'>,
  {time, openLogs}: {readonly time: string; readonly openLogs: () => void},
): Notice {
  return {
    key: LAUNCH_FAILED_KEY,
    kind: 'warning',
    icon: 'warning',
    title: '프로그램 시작 준비를 마칠 수 없습니다.',
    time,
    meta: [tasks.map(launchTaskName).join(', ')],
    actions: [{icon: 'folder', label: '로그 폴더 열기', onSelect: openLogs}],
  };
}

/**
 * The card of an NDI problem: no NDI Runtime on this PC, a GPU path that fell
 * back to the plain one, or an NDI output that failed and shows its capture
 * window.
 */
export function ndiCard(
  kind: 'ndi-runtime-missing' | 'ndi-gpu-fallback' | 'ndi-failed',
): Notice {
  switch (kind) {
    case 'ndi-runtime-missing':
      return warningNotice(
        kind,
        'NDI Runtime을 찾을 수 없으므로 NDI로 출력할 수 없습니다.',
        ['캡처용 창을 사용할 수 있습니다.'],
      );
    case 'ndi-gpu-fallback':
      return warningNotice(
        kind,
        '하드웨어 가속으로 출력할 수 없으므로 일반 방식으로 출력합니다.',
      );
    case 'ndi-failed':
      return warningNotice(kind, 'NDI 출력을 시작할 수 없습니다.', [
        '캡처용 창으로 표시 중',
      ]);
  }
}

/** The card of a 진행 복구 기록 or 백업 that could not be saved, under `key`. */
export function protectionWriteCard(
  key: string,
  target: AppProblemOf<'protection-write'>['target'],
): Notice {
  return warningNotice(
    key,
    target === 'record'
      ? '진행 복구 기록을 저장할 수 없습니다.'
      : '백업을 저장할 수 없습니다.',
  );
}

/** The card shown after the window's pictures were drawn again. */
export function graphicsRecoveredCard(time: string): Notice {
  return {
    key: 'graphics-recovered',
    kind: 'info',
    icon: 'refresh',
    title: '화면을 다시 그렸습니다.',
    time,
  };
}

export function macroMissingTargetCard(
  {macroId, name, targets}: AppProblemOf<'macro-missing-target'>,
  time: string,
): Notice {
  return {
    key: `macro-missing-target:${macroId}`,
    kind: 'warning',
    icon: 'warning',
    title: '일부 동작을 실행할 수 없습니다.',
    time,
    meta: [`${name || UNNAMED_MACRO}, ${macroTargetText(targets)}`],
  };
}
