import {selectedScreenIn, useScreensSelection} from './selection';
import {sameJson} from '@core/common/sameJson';
import type {Screen} from '@core/schema/screens/screens';
import {
  undoTimeline,
  undoFailure,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import type {NamedDocument} from '@core/schema/app/settingsDocuments';
import type {SettingsDocumentEditor} from './settingsDocumentEditor';

type Screens = readonly Screen[];

/** Restore only the recipient and released screens if they still match. */
function restore(
  current: Screens,
  from: Screens,
  to: Screens,
): Screens | undefined {
  const changed = new Set(
    [...from, ...to]
      .filter(screen => !from.includes(screen) || !to.includes(screen))
      .map(screen => screen.id),
  );
  const affected = (screens: Screens) =>
    screens.filter(screen => changed.has(screen.id));
  if (!sameJson(affected(current), affected(from))) return undefined;
  const restored = current.flatMap(screen => {
    if (!changed.has(screen.id)) return [screen];
    const previous = to.find(row => row.id === screen.id);
    return previous === undefined ? [] : [previous];
  });
  return [
    ...restored,
    ...to.filter(
      screen =>
        changed.has(screen.id) && !from.some(row => row.id === screen.id),
    ),
  ];
}

/** One applied monitor choice, including the creation of its recipient. */
export function recordMonitorTransfer(
  documents: SettingsDocumentEditor<NamedDocument<'screens'>>,
  {before, after}: {before: Screens; after: Screens},
  report: (notice: Notice) => void,
): void {
  const released = before.filter(
    screen =>
      screen.display !== undefined &&
      after.some(row => row.id === screen.id && row.display === undefined),
  );
  if (released.length === 0) return;
  const listeners = new Set<() => void>();
  let applied = true;
  let busy = false;
  const owner: UndoOwner = {
    async replay(kind, notify) {
      if (busy || applied !== (kind === 'undo')) return false;
      busy = true;
      try {
        const done = await documents.change(value => {
          const screens =
            kind === 'undo'
              ? restore(value.screens, after, before)
              : restore(value.screens, before, after);
          return screens === undefined ? undefined : {...value, screens};
        });
        if (!done) {
          notify(undoFailure(kind, '모니터 지정'));
          return false;
        }
        applied = kind === 'redo';
        if (applied) announce();
        else for (const close of listeners) close();
        return true;
      } finally {
        busy = false;
      }
    },
  };
  function announce(): void {
    report({
      key: 'screens:monitor-transfer',
      kind: 'info',
      icon: 'monitor',
      title: released.map(screen => `${screen.name}: 모니터 미지정`).join(', '),
      time: noticeTime(),
      actions: [
        {
          icon: 'undo',
          label: '되돌리기',
          onSelect: () => {
            if (!applied || busy) return;
            owner
              .replay('undo', report)
              .then(done => {
                if (!done) return;
                undoTimeline.drop(owner);
                if (before.length === after.length) return;
                const view = useScreensSelection.getState();
                const screens = documents.getSnapshot()?.value.screens;
                if (screens === undefined) return;
                const selected = selectedScreenIn(view.selection, screens);
                if (selected !== undefined) view.selectAndFocus(selected.id);
              })
              .catch(() => report(undoFailure('undo', '모니터 지정')));
          },
        },
      ],
      subscribeUntilResolved: close => {
        if (!applied) {
          close();
          return undefined;
        }
        listeners.add(close);
        return () => listeners.delete(close);
      },
    });
  }
  undoTimeline.record(owner);
  announce();
}
