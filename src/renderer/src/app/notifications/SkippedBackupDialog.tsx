import type {LlpApi} from '@contracts/ipc/api';
import type {PrepActions} from '../usePrepActions';
import {useState} from 'react';
import {BackupDialog} from '@renderer/platform/BackupDialog';
import {settle} from '@renderer/platform/settle';
import type {SongId, ThemeId} from '@core/schema/common/ids';
import {VersionsDialog} from '@renderer/features/service/list/VersionsDialog';
import {SongBackupDialog} from '@renderer/features/songs/library/SongBackupDialog';
import {useLibrary} from '@renderer/features/songs/library/useLibrary';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import type {SkippedSelection} from './useProblemNotices';

interface Props {
  readonly selection: SkippedSelection;
  readonly api: LlpApi;
  readonly onClose: () => void;
  readonly onProblem: (notice: Notice) => void;
  readonly showSong: PrepActions['showSong'];
}

export function SkippedBackupDialog(props: Props) {
  const {
    selection: {backup, name, opened},
    onClose,
    onProblem,
  } = props;
  if (backup.kind === 'theme') {
    return <SkippedThemeBackup {...props} id={backup.id} />;
  }
  if (backup.kind === 'service') {
    return (
      <VersionsDialog
        target={{id: backup.id, name}}
        onClose={onClose}
        onProblem={onProblem}
        onOpened={opened}
      />
    );
  }
  return <SkippedSongBackup {...props} id={backup.id} />;
}

function SkippedSongBackup({
  api,
  selection,
  showSong,
  onProblem,
  onClose,
  id,
}: Props & {readonly id: SongId}) {
  const score = selection.backup.kind === 'score' ? true : undefined;
  const library = useLibrary(
    api,
    ({document}) => {
      onClose();
      showSong(document, 0, selection.opened);
    },
    {
      score,
      onProblem,
      navigating: true,
    },
  );
  return (
    <SongBackupDialog
      api={api}
      song={{id, title: selection.name, ...(score ? {score} : {})}}
      busy={library.busy || library.loading}
      onClose={onClose}
      onProblem={onProblem}
      onOpen={library.copyBackup}
    />
  );
}

function SkippedThemeBackup({
  api,
  selection,
  id,
  onClose,
  onProblem,
}: Props & {readonly id: ThemeId}) {
  const [busy, setBusy] = useState(false);
  const failed = () => {
    onProblem(warningNotice('theme-versions', '테마를 열 수 없습니다.'));
    onClose();
  };
  return (
    <BackupDialog
      openLabel="복원"
      name={selection.name}
      busy={busy}
      onClose={onClose}
      failed={failed}
      list={async () => {
        const result = await settle(api, 'Could not list theme versions', () =>
          api.library.themeVersions({kind: 'list', themeId: id}),
        );
        return result?.kind === 'list' ? result.versions : undefined;
      }}
      read={async key => {
        const result = await settle(api, 'Could not read a theme version', () =>
          api.library.themeVersions({kind: 'read', themeId: id, key}),
        );
        return result?.kind === 'read' ? result.theme : undefined;
      }}
      count={() => '테마'}
      preview={theme => <p>{theme.name}</p>}
      onOpen={(_, version) => {
        setBusy(true);
        settle(api, 'Could not restore a theme', () =>
          api.library.themeVersions({
            kind: 'restore',
            themeId: id,
            key: version.key,
          }),
        )
          .then(result => {
            if (result?.kind !== 'restore') {
              failed();
              return;
            }
            selection.opened();
            onClose();
          })
          .catch(console.error);
      }}
    />
  );
}
