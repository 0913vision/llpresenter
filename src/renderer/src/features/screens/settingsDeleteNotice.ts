import {deleteNotice} from '@renderer/ui/popups/deleteNotice';

export function settingsDeleteNotice(
  kind: 'screen' | 'theme',
  row: {readonly id: string; readonly name: string},
  undo: () => void,
) {
  return deleteNotice(
    {key: `${kind}:deleted:${row.id}`, name: row.name},
    undo,
    close =>
      window.llp?.settings.subscribe(document => {
        const rows =
          kind === 'screen' && document.name === 'screens'
            ? document.value.screens
            : kind === 'theme' && document.name === 'themes'
              ? document.value.themes
              : undefined;
        if (rows?.some(item => item.id === row.id)) close();
      }),
  );
}
