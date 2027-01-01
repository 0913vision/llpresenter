import {render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {expect, it, vi} from 'vitest';
import {createThemeId} from '@core/schema/common/ids';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {builtIn} from '@fixtures/core/themeOutput';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {fixtureSong} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {SkippedBackupDialog} from '@renderer/app/notifications/SkippedBackupDialog';

const versions = [{key: 'saved', time: 1000, count: 1, backup: true}];

it('restores the selected theme version under the skipped file ID', async () => {
  const id = createThemeId('00000000-0000-4000-8000-000000000701');
  const theme = {...builtIn(BUILT_IN_THEME_IDS.lyrics), id, name: 'Evening'};
  const api = mockLlpApi({
    library: {
      themeVersions: async request => {
        switch (request.kind) {
          case 'list':
            return {kind: 'list', versions};
          case 'read':
            return {kind: 'read', theme};
          case 'restore':
            return {kind: 'restore'};
        }
      },
    },
  });
  const requests = vi.spyOn(api.library, 'themeVersions');
  const opened = vi.fn();
  render(
    <SkippedBackupDialog
      api={api}
      selection={{name: 'Broken', backup: {kind: 'theme', id}, opened}}
      onClose={vi.fn()}
      onProblem={vi.fn()}
      showSong={vi.fn()}
    />,
  );
  await screen.findByText(theme.name);
  expect(screen.queryByRole('button', {name: '사본으로 열기'})).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', {name: '복원'}));
  expect(requests).toHaveBeenCalledWith({
    kind: 'restore',
    themeId: id,
    key: 'saved',
  });
  await waitFor(() => expect(opened).toHaveBeenCalledOnce());
});

it('offers to open a copy of a skipped score', async () => {
  const song = {...fixtureSong(1, 'Score').song, score: true as const};
  const api = mockLlpApi({
    library: {
      versions: async request =>
        request.kind === 'list'
          ? {kind: 'list', versions}
          : {kind: 'read', song},
    },
  });
  window.llp = api;
  render(
    <SkippedBackupDialog
      api={api}
      selection={{
        name: song.title,
        backup: {kind: 'score', id: song.id},
        opened: vi.fn(),
      }}
      onClose={vi.fn()}
      onProblem={vi.fn()}
      showSong={vi.fn()}
    />,
  );
  await screen.findByRole('img', {name: /Invented words 1/});
  expect(screen.getByRole('button', {name: '사본으로 열기'})).toBeDefined();
});
