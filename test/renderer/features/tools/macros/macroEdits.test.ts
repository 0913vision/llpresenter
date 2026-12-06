import {expect, it, vi} from 'vitest';
import type {EditResult} from '@core/schema/services/contentEdit';
import {
  parseSettingsDocument,
  type SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {deferred} from '@fixtures/renderer/features/tools/quickTesting';
import {saveMacroEdit} from '@renderer/features/tools/macros/macroEdits';
import {MACRO_FILE_LIMITS} from '@core/schema/tools/macros';

const raw = {
  id: '00000000-0000-4000-8000-000000000001',
  name: ' 시작 ',
  icon: 'star',
  color: 'teal',
  actions: [],
};
const group = {
  id: '00000000-0000-4000-8000-000000000002',
  name: '주일',
  macroIds: [],
  future: 'kept',
};
function document(
  macros: readonly object[] = [],
  collections: readonly object[] = [group],
  revision = 1,
) {
  const parsed = parseSettingsDocument({
    name: 'macros',
    revision,
    access: 'editable',
    value: {
      format: 'llsettings.macros',
      schemaVersion: 1,
      macros,
      collections,
      future: 'kept',
    },
  });
  if (!parsed.ok || parsed.value.name !== 'macros') {
    throw new Error('Invalid macro fixture');
  }
  return parsed.value;
}
const item = document([raw]).value.macros[0];
const collection = document().value.collections[0];
if (!item || !collection) throw new Error('Missing fixture');

it('adds to the shown collection and removes memberships on deletion', async () => {
  const full = document(
    [{...raw, name: '시작', future: true}],
    [{...group, macroIds: [item.id]}],
  );
  const get = vi.fn().mockResolvedValueOnce(document()).mockResolvedValue(full);
  const edit = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 2}});
  const api = mockLlpApi({settings: {get, edit}});
  await saveMacroEdit(api, {kind: 'add', item, collection: collection.id});
  expect(edit).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      value: {
        ...document().value,
        macros: [{...item, name: '시작'}],
        collections: [{...group, macroIds: [item.id]}],
      },
    }),
  );
  await saveMacroEdit(api, {kind: 'delete', id: item.id});
  expect(edit).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      value: {
        ...full.value,
        macros: [],
        collections: [{...group, macroIds: []}],
      },
    }),
  );
});

it('retries a stale partial edit on the latest settings while close waits for the read', async () => {
  const read = deferred<ReturnType<typeof document>>();
  const newer = document([{...raw, color: 'rose', future: true}], [group], 2);
  const get = vi
    .fn()
    .mockReturnValueOnce(read.promise)
    .mockResolvedValue(newer);
  const edit = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'stale'},
    })
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 3}});
  const api = mockLlpApi({settings: {get, edit}});
  const writing = saveMacroEdit(api, {
    kind: 'update',
    id: item.id,
    changes: {name: '새 이름'},
  });
  const flushed = pendingWritesOf(api).flush();
  read.resolve(document([raw]));
  await writing;
  await flushed;
  expect(edit).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      baseRevision: 2,
      value: {
        ...newer.value,
        macros: [{...raw, name: '새 이름', color: 'rose', future: true}],
      },
    }),
  );
});

it('writes the dialog fields together and preserves other macro settings', async () => {
  const doc = document([{...raw, runOnStartup: true, future: true}]);
  const edit = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 2}});
  const api = mockLlpApi({settings: {get: async () => doc, edit}});
  const details = {
    name: '새 이름',
    icon: 'macro',
    color: 'green',
    actions: [{kind: 'clearAll'}],
  } as const;
  await saveMacroEdit(api, {kind: 'save-details', item, details});
  expect(edit).toHaveBeenCalledOnce();
  expect(edit).toHaveBeenCalledWith(
    expect.objectContaining({
      value: {...doc.value, macros: [{...doc.value.macros[0], ...details}]},
    }),
  );
});

it('refuses to save a dialog over actions changed since it opened', async () => {
  const doc = document([{...raw, actions: [{kind: 'clearAll'}]}]);
  const edit = vi.fn();
  const api = mockLlpApi({settings: {get: async () => doc, edit}});
  await expect(
    saveMacroEdit(api, {kind: 'save-details', item, details: item}),
  ).rejects.toThrow('Macro details changed');
  expect(edit).not.toHaveBeenCalled();
});

it('updates memberships without duplicates and reports persistence failures as applied', async () => {
  const doc = document([raw], [{...group, macroIds: [item.id]}]);
  const failure = {
    ok: false,
    error: {reason: 'write-failed', message: 'disk'},
  } as const;
  const edit = vi.fn().mockResolvedValue(failure);
  const api = mockLlpApi({settings: {get: async () => doc, edit}});
  await expect(
    saveMacroEdit(api, {
      kind: 'membership',
      id: item.id,
      collection: collection.id,
      member: true,
    }),
  ).resolves.toMatchObject({ok: true});
  expect(edit).not.toHaveBeenCalled();
  await expect(
    saveMacroEdit(api, {
      kind: 'membership',
      id: item.id,
      collection: collection.id,
      member: false,
    }),
  ).resolves.toEqual(failure);
  expect(edit).toHaveBeenCalledWith(
    expect.objectContaining({
      value: {...doc.value, collections: [{...group, macroIds: []}]},
    }),
  );
  await expect(
    saveMacroEdit(api, {kind: 'update', id: item.id, changes: {name: ' '}}),
  ).rejects.toThrow('Invalid macro name');
});

it('duplicates next to its source in the list and its collections', async () => {
  const copyId = document([
    {...raw, id: '00000000-0000-4000-8000-000000000003'},
  ]).value.macros[0]?.id;
  if (!copyId) throw new Error('Missing copy ID');
  const doc = document(
    [{...raw, name: 'Source', future: true}],
    [{...group, macroIds: [item.id]}],
  );
  const edit = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 2}});
  const api = mockLlpApi({settings: {get: async () => doc, edit}});
  await saveMacroEdit(api, {kind: 'duplicate', id: item.id, copyId});
  expect(edit).toHaveBeenCalledWith(
    expect.objectContaining({
      value: {
        ...doc.value,
        macros: [
          doc.value.macros[0],
          {
            ...doc.value.macros[0],
            id: copyId,
            name: 'Source 복사본',
          },
        ],
        collections: [{...group, macroIds: [item.id, copyId]}],
      },
    }),
  );
});

it('names a second copy 복사본 2', async () => {
  const copyId = document([
    {...raw, id: '00000000-0000-4000-8000-000000000003'},
  ]).value.macros[0]?.id;
  if (!copyId) throw new Error('Missing copy ID');
  const taken = {...raw, id: '00000000-0000-4000-8000-000000000004'};
  const doc = document([
    {...raw, name: 'Source'},
    {...taken, name: 'Source 복사본'},
  ]);
  const edit = vi
    .fn<(request: SettingsEdit) => Promise<EditResult>>()
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 2}});
  await saveMacroEdit(mockLlpApi({settings: {get: async () => doc, edit}}), {
    kind: 'duplicate',
    id: item.id,
    copyId,
  });

  const request = edit.mock.calls[0]?.[0];
  if (request?.type !== 'settings.update' || request.name !== 'macros') {
    throw new Error('Expected a macros update');
  }
  expect(request.value.macros.map(macro => macro.name)).toEqual([
    'Source',
    'Source 복사본 2',
    'Source 복사본',
  ]);
});

it('duplicates the latest source after a stale revision and treats a repeated ID as applied', async () => {
  const copyId = document([
    {...raw, id: '00000000-0000-4000-8000-000000000003'},
  ]).value.macros[0]?.id;
  if (!copyId) throw new Error('Missing copy ID');
  const newer = document([{...raw, name: 'Newer', color: 'rose'}], [group], 2);
  const get = vi
    .fn()
    .mockResolvedValueOnce(document([raw]))
    .mockResolvedValueOnce(newer);
  const edit = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'stale'},
    })
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 3}});
  await saveMacroEdit(mockLlpApi({settings: {get, edit}}), {
    kind: 'duplicate',
    id: item.id,
    copyId,
  });
  expect(edit).toHaveBeenLastCalledWith(
    expect.objectContaining({
      baseRevision: 2,
      value: {
        ...newer.value,
        macros: [
          newer.value.macros[0],
          {
            ...newer.value.macros[0],
            id: copyId,
            name: 'Newer 복사본',
          },
        ],
      },
    }),
  );
  const existing = document([raw, {...raw, id: copyId}], [group], 3);
  const retry = vi.fn();
  await saveMacroEdit(
    mockLlpApi({settings: {get: async () => existing, edit: retry}}),
    {kind: 'duplicate', id: item.id, copyId},
  );
  expect(retry).not.toHaveBeenCalled();
});

it('refuses a change to a 매크로 or a collection that is gone, and one past the limits', async () => {
  const second = {...group, id: '00000000-0000-4000-8000-000000000009'};
  const secondId = document([], [second]).value.collections[0]?.id;
  if (secondId === undefined) throw new Error('Missing collection');
  const saved = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: 'macros', revision: 2}});
  const at = (doc: ReturnType<typeof document>) =>
    mockLlpApi({settings: {get: async () => doc, edit: saved}});
  const empty = at(document());
  await expect(
    saveMacroEdit(empty, {kind: 'update', id: item.id, changes: {icon: 'x'}}),
  ).rejects.toThrow('Macro no longer exists');
  await expect(
    saveMacroEdit(empty, {
      kind: 'membership',
      id: item.id,
      collection: collection.id,
      member: true,
    }),
  ).rejects.toThrow('Macro no longer exists');
  await expect(
    saveMacroEdit(at(document([raw], [])), {
      kind: 'membership',
      id: item.id,
      collection: collection.id,
      member: true,
    }),
  ).rejects.toThrow('Collection no longer exists');
  const fullGroup = {
    ...group,
    macroIds: Array.from(
      {length: MACRO_FILE_LIMITS.collectionItems},
      (_, index) =>
        `00000000-0000-4000-8000-${String(100 + index).padStart(12, '0')}`,
    ),
  };
  await expect(
    saveMacroEdit(at(document([raw], [fullGroup])), {
      kind: 'membership',
      id: item.id,
      collection: collection.id,
      member: true,
    }),
  ).rejects.toThrow('Collection is full');
  expect(saved).not.toHaveBeenCalled();

  await saveMacroEdit(
    at(document([raw], [{...group, macroIds: [item.id]}, second])),
    {
      kind: 'move',
      id: item.id,
      from: collection.id,
      to: secondId,
    },
  );
  const written: unknown = saved.mock.lastCall?.[0];
  expect(written).toMatchObject({
    value: {
      collections: [
        {...group, macroIds: []},
        {...second, macroIds: [item.id]},
      ],
    },
  });
});
