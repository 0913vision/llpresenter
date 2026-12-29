import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import userEvent from '@testing-library/user-event';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {createServiceId} from '@core/schema/common/ids';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {ids, pastDocument} from '@fixtures/core/serviceList';
import {applyService} from '@renderer/session/show/show';
import {sampleService} from '@fixtures/renderer/session/sampleService';
import {ServiceOrderHeader} from '@renderer/features/service/order/picker/ServiceOrderHeader';
import {serviceRowMenuEntries} from '@renderer/features/service/order/picker/serviceRowMenu';
import {menuItems} from '@renderer/ui/menus/menuModel';
import {useShow} from '@renderer/session/show/showStore';
import {NAME_LIMIT} from '@core/schema/common/primitives';

const copyId = createServiceId('40000000-0000-4000-8000-000000000003');
const pastName = pastDocument.service.name;

it('explains busy commands without hiding read-only and open-service protections', () => {
  const entry: ServiceEntry = {
    id: ids.past,
    name: pastName,

    access: 'editable',
  };
  const input = {
    entry,
    currentId: null,
    busy: true,
    rename: vi.fn(),
    save: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
  };
  const busy = menuItems(serviceRowMenuEntries(input));
  for (const id of ['rename', 'save-template', 'duplicate', 'delete']) {
    expect(busy.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '예배 저장 중',
    });
  }
  const protectedRows = menuItems(
    serviceRowMenuEntries({
      ...input,
      entry: {...entry, access: 'readOnly'},
      currentId: entry.id,
    }),
  );
  expect(protectedRows.find(row => row.id === 'rename')?.title).toBe(
    '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
  );
  expect(protectedRows.find(row => row.id === 'delete')?.title).toBe(
    '열린 예배는 삭제할 수 없습니다.',
  );
});
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  applyService(null);
  applyService({...sampleService, id: ids.created, name: '열린 예배'});
});
afterEach(() => {
  cleanup();
  delete window.llp;
  applyService(null);
});

function setup(name = pastName) {
  let entries: readonly ServiceEntry[] = [
    {
      id: ids.created,
      name: '열린 예배',

      access: 'editable',
    },
    {
      id: ids.past,
      name,

      access: 'editable',
    },
  ];
  let push: (list: readonly ServiceEntry[]) => void = () => undefined;
  const document = {
    ...pastDocument,
    service: {...pastDocument.service, future: {keep: true}},
    revision: 7,
  };
  const edit = vi.fn(async (change: ContentEdit): Promise<EditResult> => {
    if (change.type === 'service.update') {
      entries = entries.map(entry =>
        entry.id === change.service.id
          ? {...entry, name: change.service.name}
          : entry,
      );
      push(entries);
      return {ok: true, value: {id: change.service.id, revision: 8}};
    }
    if (change.type === 'service.create') {
      entries = [
        ...entries,
        {id: copyId, name: change.name, access: 'editable'},
      ];
      push(entries);
      return {ok: true, value: {id: copyId, revision: 1}};
    }
    if (change.type === 'service.saveAsTemplate') {
      return {ok: true, value: {id: ids.template, revision: 1}};
    }
    if (change.type === 'service.delete') {
      return {ok: true, value: {id: change.serviceId, revision: null}};
    }
    if (
      change.type === 'content.undoDelete' ||
      change.type === 'content.redoDelete'
    ) {
      return {ok: true, value: {id: change.id, revision: 1}};
    }
    throw new Error('Unexpected service edit');
  });
  const api = mockLlpApi({
    services: {
      list: async () => entries,
      get: async id => ({
        ...document,
        service: {
          ...document.service,
          id: createServiceId(id),
          name:
            entries.find(entry => entry.id === id)?.name ??
            document.service.name,
        },
      }),
      subscribeList: listener => {
        push = listener;
        return () => undefined;
      },
    },
    content: {edit},
  });
  const open = vi.spyOn(api.service, 'open');
  const onProblem = vi.fn();
  window.llp = api;
  render(<ServiceOrderHeader onProblem={onProblem} />);
  return {api, edit, open, onProblem, document};
}

async function openPicker(name = pastName) {
  fireEvent.click(
    screen.getByRole('button', {
      name: useShow.getState().serviceId === null ? '예배 순서' : '열린 예배',
    }),
  );
  return screen.findByRole('menuitemradio', {name: new RegExp(`^${name}`)});
}
async function context(query = '', name = pastName) {
  const contextTarget = await openPicker(name);
  if (query) {
    fireEvent.change(screen.getByRole('combobox'), {target: {value: query}});
  }
  fireEvent.contextMenu(contextTarget, {clientX: 80, clientY: 120});
  expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
  return screen.getByRole('menu', {name: '예배 메뉴'});
}

it('lists the service menu rows and groups in spec order without opening the service', async () => {
  const {edit, open} = setup();
  const menu = await context();
  expect(
    [...menu.querySelectorAll('[role=menuitem], [role=separator]')].map(row =>
      row.getAttribute('role') === 'separator' ? '|' : row.textContent,
    ),
  ).toEqual([
    '열기',
    '|',
    '이름 바꾸기',
    '|',
    '복제',
    '|',
    '예배를 템플릿으로 저장…',
    '|',
    '삭제',
  ]);
  expect(open).not.toHaveBeenCalled();
  expect(edit).not.toHaveBeenCalled();
});

async function expectMarked(
  open: ReturnType<typeof setup>['open'],
  {
    name,
    query,
    serviceId,
  }: {name: string; query: string; serviceId: ServiceEntry['id']},
) {
  const search = screen.getByRole('combobox');
  expect(document.activeElement).toBe(search);
  expect(search).toHaveProperty('value', query);
  const row = screen.getByRole('menuitemradio', {name: new RegExp(`^${name}`)});
  expect(row.getAttribute('data-pointed')).toBe('true');
  expect(open).not.toHaveBeenCalled();
  fireEvent.keyDown(search, {key: 'Enter', code: 'Enter'});
  await waitFor(() =>
    expect(open).toHaveBeenCalledExactlyOnceWith({serviceId}),
  );
}

it.each([
  {name: pastName, query: '주일', retained: '주일'},
  {name: `${'가'.repeat(NAME_LIMIT - 1)}나`, query: '나', retained: ''},
])(
  'marks the copy and restores search with "$retained" after copying under "$query"',
  async ({name, query, retained}) => {
    const {edit, open} = setup(name);
    fireEvent.click(
      within(await context(query, name)).getByRole('menuitem', {name: '복제'}),
    );
    const surface = screen
      .getByRole('combobox')
      .closest<HTMLElement>('[role="menu"]');
    surface?.focus();
    expect(document.activeElement).toBe(surface);
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
    const copy = edit.mock.calls[0]?.[0];
    if (copy?.type !== 'service.create') throw new Error('Expected a copy');
    await expectMarked(open, {
      name: copy.name,
      query: retained,
      serviceId: copyId,
    });
  },
);

it('reports a failed copy and returns Enter to the source service', async () => {
  const {edit, open, onProblem} = setup();
  edit.mockResolvedValueOnce({
    ok: false,
    error: {reason: 'invalid', message: 'Invalid service'},
  });
  fireEvent.click(
    within(await context('주일')).getByRole('menuitem', {name: '복제'}),
  );
  await waitFor(() =>
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({key: 'service-row:duplicate'}),
    ),
  );
  await expectMarked(open, {
    name: pastName,
    query: '주일',
    serviceId: ids.past,
  });
});

it('copies the clicked service as a new service file with the copy name and new item ids', async () => {
  const {edit, document: source} = setup();
  fireEvent.click(
    within(await context()).getByRole('menuitem', {name: '복제'}),
  );
  await waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
  expect(edit.mock.calls[0]?.[0]).toEqual({
    type: 'service.create',
    name: `${pastName} 복사본`,

    templateId: null,
  });
  const fill = edit.mock.calls[1]?.[0];
  if (fill?.type !== 'service.update') throw new Error('Expected the fill');
  expect(fill.service).toMatchObject({
    id: copyId,
    name: `${pastName} 복사본`,
    future: {keep: true},
  });
  expect(fill.service.order).toHaveLength(source.service.order.length);
  expect(fill.service.order.map(item => item.id)).not.toEqual(
    source.service.order.map(item => item.id),
  );
  expect(useShow.getState().serviceId).toBe(ids.created);
});

it('renames inline through the existing service revision/save path and preserves unknown fields', async () => {
  const {edit, open, document: source} = setup();
  fireEvent.click(
    within(await context('주일')).getByRole('menuitem', {name: '이름 바꾸기'}),
  );
  const field = await screen.findByRole('textbox', {name: `${pastName} 이름`});
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute('maxlength')).toBe(String(NAME_LIMIT));
  fireEvent.change(field, {target: {value: '  새 예배 이름  '}});
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter'});
  await waitFor(() =>
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'service.update',
      service: {...source.service, name: '새 예배 이름'},
      baseRevision: 7,
    }),
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(
    screen.getByRole('menuitemradio', {name: /^새 예배 이름/}),
  ).toBeTruthy();
  expect(useShow.getState().serviceId).toBe(ids.created);
  await expectMarked(open, {
    name: '새 예배 이름',
    query: '',
    serviceId: ids.past,
  });
});

it('cancels an inline rename with Escape without closing the picker', async () => {
  const {edit} = setup();
  fireEvent.click(
    within(await context()).getByRole('menuitem', {name: '이름 바꾸기'}),
  );
  const field = await screen.findByRole('textbox', {name: `${pastName} 이름`});
  fireEvent.change(field, {target: {value: '취소할 이름'}});
  fireEvent.keyDown(field, {key: 'Escape', code: 'Escape'});
  expect(screen.getByRole('menu', {name: '예배 선택'})).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole('combobox', {name: '검색'}),
  );
  expect(edit).not.toHaveBeenCalled();
});

it.each([true, false])(
  'saves the clicked service as a template with an open service=%s',
  async hasOpenService => {
    const {edit, open} = setup();
    if (!hasOpenService) act(() => applyService(null));
    fireEvent.click(
      within(await context()).getByRole('menuitem', {
        name: '예배를 템플릿으로 저장…',
      }),
    );
    const naming = screen.getByRole('dialog', {name: '템플릿으로 저장'});
    expect(within(naming).getByRole('textbox', {name: '이름'})).toHaveProperty(
      'value',
      pastName,
    );
    fireEvent.click(within(naming).getByRole('button', {name: '저장'}));
    await waitFor(() =>
      expect(edit).toHaveBeenCalledExactlyOnceWith({
        type: 'service.saveAsTemplate',
        serviceId: ids.past,
        name: pastName,
      }),
    );
    expect(screen.queryByRole('menu')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  },
);

it('reports a refused inline rename and keeps the original service', async () => {
  const {edit, onProblem} = setup();
  edit.mockResolvedValueOnce({
    ok: false,
    error: {reason: 'stale', message: 'Invented conflict'},
  });
  fireEvent.click(
    within(await context()).getByRole('menuitem', {name: '이름 바꾸기'}),
  );
  const field = await screen.findByRole('textbox', {name: `${pastName} 이름`});
  fireEvent.change(field, {target: {value: '저장할 수 없는 이름'}});
  fireEvent.keyDown(field, {key: 'Enter', code: 'Enter'});
  await waitFor(() =>
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({title: '이름을 바꿀 수 없습니다.'}),
    ),
  );
  expect(screen.getByDisplayValue('저장할 수 없는 이름')).toBe(field);
  expect(field.getAttribute('aria-invalid')).toBe('true');
});

it('makes the picker inert while the open service renames and commits an outside-field click', async () => {
  const {edit, open} = setup();
  await openPicker();
  fireEvent.contextMenu(
    screen.getByRole('menuitemradio', {name: /^열린 예배/}),
  );
  fireEvent.click(
    within(screen.getByRole('menu', {name: '예배 메뉴'})).getByRole(
      'menuitem',
      {name: '이름 바꾸기'},
    ),
  );
  const field = await screen.findByRole('textbox', {name: '열린 예배 이름'});
  fireEvent.change(field, {target: {value: '새로 적은 예배'}});
  const create = screen.getByRole('menuitem', {name: '새 예배…'});
  fireEvent.pointerMove(create, {pointerType: 'mouse'});
  expect(create.getAttribute('data-pointed')).toBe('false');
  expect(create.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(create);
  await waitFor(() => expect(edit).toHaveBeenCalledOnce());
  expect(edit.mock.calls[0]?.[0]).toMatchObject({
    type: 'service.update',
    service: {id: ids.created, name: '새로 적은 예배'},
  });
  expect(screen.queryByRole('dialog', {name: '새 예배'})).toBeNull();
  expect(screen.getByRole('menu', {name: '예배 선택'})).toBeDefined();
  expect(open).not.toHaveBeenCalled();
});

it('uses the existing conflict prompt and saves a new template for the clicked service', async () => {
  const {api, edit} = setup();
  vi.spyOn(api.templates, 'list').mockResolvedValue([
    {id: ids.template, name: pastName, access: 'editable'},
  ]);
  fireEvent.click(
    within(await context()).getByRole('menuitem', {
      name: '예배를 템플릿으로 저장…',
    }),
  );
  fireEvent.click(
    within(screen.getByRole('dialog', {name: '템플릿으로 저장'})).getByRole(
      'button',
      {name: '저장'},
    ),
  );
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(
    within(dialog).getByRole('button', {name: '새 템플릿으로 저장'}),
  );
  await waitFor(() =>
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'service.saveAsTemplate',
      serviceId: ids.past,
      name: `${pastName} 복사본`,
    }),
  );
});

it('disables deleting the open service', async () => {
  const {edit} = setup();
  await openPicker();
  fireEvent.contextMenu(
    screen.getByRole('menuitemradio', {name: /^열린 예배/}),
  );
  const remove = within(
    screen.getByRole('menu', {name: '예배 메뉴'}),
  ).getByRole('menuitem', {name: '삭제'});
  expect(remove.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(remove);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(edit).not.toHaveBeenCalled();
});

it('deletes the clicked closed service immediately and offers undo', async () => {
  const {edit, open} = setup();
  fireEvent.click(
    within(await context()).getByRole('menuitem', {name: '삭제'}),
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() =>
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'service.delete',
      serviceId: ids.past,
    }),
  );
  expect(open).not.toHaveBeenCalled();
  const anchor = screen.getByRole('button', {name: '열린 예배'});
  anchor.focus();
  fireEvent.keyDown(anchor, {key: 'z', code: 'KeyZ', ctrlKey: true});
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      type: 'content.undoDelete',
      area: 'service',
      id: ids.past,
    }),
  );
});

it.each([{key: 'ContextMenu'}, {key: 'F10', shiftKey: true}])(
  'opens the pointed row menu with $key',
  async keys => {
    setup();
    await openPicker();
    fireEvent.keyDown(screen.getByRole('combobox', {name: '검색'}), {
      key: 'ArrowDown',
    });
    fireEvent.keyDown(screen.getByRole('combobox', {name: '검색'}), keys);
    expect(screen.getByRole('menu', {name: '예배 메뉴'})).toBeTruthy();
  },
);
