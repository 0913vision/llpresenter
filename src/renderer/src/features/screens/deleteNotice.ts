import {noticeTime, type Notice} from '@renderer/ui/popups/notices';

interface DeletedRow {
  readonly id: string;
  readonly name: string;
}

/** Both undo paths restore the row through the same settings feed. */
export function deleteNotice(
  kind: 'screen' | 'theme',
  row: DeletedRow,
  undo: () => void,
): Notice {
  return {
    key: `${kind}:deleted:${row.id}`,
    kind: 'info',
    icon: 'trash',
    title: `${row.name} 삭제함`,
    time: noticeTime(),
    actions: [{icon: 'undo', label: '되돌리기', onSelect: undo}],
    subscribeUntilResolved: close =>
      window.llp?.settings.subscribe(document => {
        const rows =
          kind === 'screen' && document.name === 'screens'
            ? document.value.screens
            : kind === 'theme' && document.name === 'themes'
              ? document.value.themes
              : undefined;
        if (rows?.some(item => item.id === row.id)) close();
      }),
  };
}
