import {noticeTime, type Notice} from '@renderer/ui/popups/notices';

interface DeletedRow {
  readonly key: string;
  readonly name: string;
}

export function deleteNotice(
  row: DeletedRow,
  undo: () => void,
  subscribeUntilResolved: NonNullable<Notice['subscribeUntilResolved']>,
): Notice {
  return {
    key: row.key,
    kind: 'info',
    icon: 'trash',
    title: `${row.name} 삭제함`,
    time: noticeTime(),
    actions: [{icon: 'undo', label: '되돌리기', onSelect: undo}],
    subscribeUntilResolved,
  };
}
