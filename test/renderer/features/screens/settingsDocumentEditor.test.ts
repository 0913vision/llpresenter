import {expect, it, vi} from 'vitest';
import type {LlpApi} from '@contracts/ipc/api';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {themes as sampleThemes} from '@fixtures/core/themeOutput';
import {SettingsDocumentEditor} from '@renderer/features/screens/settingsDocumentEditor';
import type {NamedDocument} from '@core/schema/app/settingsDocuments';

it('retains applied revisions but requires disk success for rename completion', async () => {
  const initial = settingsDocument('themes', sampleThemes());
  if (initial.name !== 'themes') throw Error('Expected themes');
  let revision = initial.revision;
  const edit = vi.fn<LlpApi['settings']['edit']>().mockImplementation(() =>
    Promise.resolve({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: 'themes', revision: ++revision},
        unchangedFiles: ['themes.json'],
      },
    }),
  );
  const report = vi.fn();
  const editor = new SettingsDocumentEditor<NamedDocument<'themes'>>(
    mockLlpApi({settings: {edit}}),
    {
      update: (base, value) => ({
        type: 'settings.update',
        name: 'themes',
        value,
        baseRevision: base.revision,
      }),
      report,
      failureTitle: '변경 내용을 저장하지 못했습니다.',
      logMessage: 'Could not save themes',
    },
  );
  editor.adopt(initial);
  expect(
    await editor.change(value => ({...value, future: 'first'}), 'saved'),
  ).toBe(false);
  expect(editor.getSnapshot()?.revision).toBe(2);
  expect(await editor.change(value => ({...value, future: 'second'}))).toBe(
    true,
  );
  expect(edit.mock.calls[1]?.[0]).toMatchObject({baseRevision: 2});
  expect(report).toHaveBeenCalledTimes(2);
});

it('writes an unchanged retry at the applied revision until saving succeeds', async () => {
  const initial = settingsDocument('themes', sampleThemes());
  if (initial.name !== 'themes') throw Error('Expected themes');
  let revision = 1;
  const edit = vi.fn<LlpApi['settings']['edit']>().mockImplementation(() =>
    Promise.resolve({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: 'themes', revision: ++revision},
        unchangedFiles: ['themes.json'],
      },
    }),
  );
  const editor = new SettingsDocumentEditor<NamedDocument<'themes'>>(
    mockLlpApi({settings: {edit}}),
    {
      update: (base, value) => ({
        type: 'settings.update',
        name: 'themes',
        value,
        baseRevision: base.revision,
      }),
      report: vi.fn(),
      failureTitle: '변경 내용을 저장하지 못했습니다.',
      logMessage: 'Could not save themes',
    },
  );
  editor.adopt(initial);
  expect(
    await editor.change(value => ({...value, future: 'draft'}), 'saved'),
  ).toBe(false);
  const applied = editor.getSnapshot();
  editor.adopt(applied);
  expect(await editor.change(value => value, 'saved')).toBe(false);
  edit.mockResolvedValueOnce({ok: true, value: {id: 'themes', revision: 4}});
  expect(await editor.change(value => value, 'saved')).toBe(true);
  expect(
    edit.mock.calls.map(([command]) =>
      'baseRevision' in command ? command.baseRevision : undefined,
    ),
  ).toEqual([1, 2, 3]);
  expect(await editor.change(value => value, 'saved')).toBe(true);
  expect(edit).toHaveBeenCalledTimes(3);
});
