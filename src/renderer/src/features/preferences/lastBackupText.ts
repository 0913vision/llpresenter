import {relativeTimeText} from '@renderer/platform/relativeTimeText';
/**
 * The time of the newest backup as 환경설정 shows it: "오늘 07:58", "어제
 * 07:58", or "10월 31일 07:58"; 없음 when there is none.
 */
export function lastBackupText(lastBackup: number | null, now: Date): string {
  return lastBackup === null ? '없음' : relativeTimeText(lastBackup, now);
}
