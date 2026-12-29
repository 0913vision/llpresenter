import {dialog} from 'electron';

/** Reports a control-page load failure before the initial splash is dismissed. */
export function showStartupError(): void {
  dialog.showErrorBox(
    '프로그램을 시작할 수 없습니다.',
    '화면을 불러올 수 없습니다.',
  );
}
