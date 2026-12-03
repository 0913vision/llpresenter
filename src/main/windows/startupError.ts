import {dialog} from 'electron';

/** Reports a control-page load failure before the initial splash is dismissed. */
export function showStartupError(): void {
  dialog.showErrorBox(
    '프로그램을 시작하지 못했습니다.',
    '화면을 불러오지 못했습니다. 프로그램을 다시 실행하십시오.',
  );
}
