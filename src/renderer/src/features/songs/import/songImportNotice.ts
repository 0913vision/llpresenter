import {noticeTime, type Notice} from '@renderer/ui/popups/notices';

/** The timed notice shown when an imported draft opens. */
export function songImportNotice(title: string, icon: string): Notice {
  return {
    key: 'song-import:done',
    kind: 'info',
    icon,
    title: `‘${title}’ 곡을 불러왔습니다.`,
    time: noticeTime(),
  };
}
