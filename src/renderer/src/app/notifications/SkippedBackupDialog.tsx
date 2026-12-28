import type {LlpApi} from '@contracts/ipc/api';
import type {PrepActions} from '../usePrepActions';
import type {SongId} from '@core/schema/common/ids';
import {VersionsDialog} from '@renderer/features/service/list/VersionsDialog';
import {SongBackupDialog} from '@renderer/features/songs/library/SongBackupDialog';
import {useLibrary} from '@renderer/features/songs/library/useLibrary';
import type {Notice} from '@renderer/ui/popups/notices';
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
