import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, onTestFinished, vi} from 'vitest';
import {emptyLayers} from '@core/schema/live/live';
import type {EditResult} from '@core/schema/services/contentEdit';
import {useThemes} from '@renderer/platform/documents/themes';
import {CAPTIONS_ID, STAGE_ID} from '@fixtures/core/screenDocuments';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {settingsDeleteHistory} from '@renderer/platform/undo/settingsDeleteHistory';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {deferred} from '@fixtures/renderer/features/tools/quickTesting';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {MessageTab} from '@renderer/features/tools/messages/MessageTab';
import {renderedToolMenuRows} from '@fixtures/renderer/features/tools/toolMenuTesting';
import {
  MAX_MESSAGE_TEMPLATES,
  newMessageTemplate,
  saveMessageEdit,
} from '@renderer/features/tools/messages/messageEdits';

const stored = {
  id: '00000000-0000-4000-8000-000000000021',
  name: '차량 이동',
  icon: 'user',
  text: '{번호} 이동 부탁드립니다',
  targets: [CAPTIONS_ID],
  duration: 45,
  future: {keep: true},
};
const newId = '00000000-0000-4000-8000-000000000022';
function messageDocument(
  templates: readonly object[] = [stored],
  revision = 1,
) {
  const document = settingsDocument(
    'messages',
    {templates, future: {root: true}},
    revision,
  );
  if (document.name !== 'messages') throw new Error('Invalid message fixture');
  return document;
}
function setup(initial = [stored]) {
  const fixture = stageFixture();
  let document = messageDocument(initial);
  fixture.documents.set('messages', document);
  const api = window.llp;
  const item = document.value.templates[0];
  if (!api || !item) throw new Error('Missing fixture');
  fixture.edit.mockImplementation(edit => {
    if (
      edit.type === 'settings.undoDelete' ||
      edit.type === 'settings.redoDelete'
    ) {
      document = messageDocument(
        edit.type === 'settings.undoDelete'
          ? initial
          : initial.filter(row => row.id !== stored.id),
        document.revision + 1,
      );
      act(() => fixture.push(document));
      return Promise.resolve({
        ok: true,
        value: {id: 'messages', revision: document.revision},
      });
    }
    if (edit.name !== 'messages') {
      throw new Error('Unexpected edit');
    }
    document = {
      ...document,
      revision: document.revision + 1,
      value: edit.value,
    };
    act(() => fixture.push(document));
    return Promise.resolve({
      ok: true,
      value: {id: 'messages', revision: document.revision},
    });
  });
  return {...fixture, api, item, current: () => document, problem: vi.fn()};
}
function button(name: string): HTMLElement {
  return screen.getByRole('button', {name});
}
function fill(name: string, value: string): void {
  fireEvent.change(screen.getByRole('textbox', {name}), {target: {value}});
}
async function openRow(action: string): Promise<void> {
  const contextTarget = await screen.findByRole('option', {name: '차량 이동'});
  fireEvent.contextMenu(contextTarget);
  expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
  fireEvent.click(screen.getByRole('menuitem', {name: action}));
}
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(newId);
});
afterEach(() => {
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});

it.each([false, true])(
  'lists message-template rows in order when locked=%s',
  async locked => {
    const fixture = setup();
    if (locked) {
      fixture.documents.set('messages', {
        ...fixture.current(),
        access: 'readOnly',
      });
    }
    render(<MessageTab />);
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '차량 이동'}),
    );
    expect(
      renderedToolMenuRows(screen.getByRole('menu', {name: '메시지'})),
    ).toEqual(['수정…', '|', '삭제']);
    if (locked) {
      for (const row of screen.getAllByRole('menuitem')) {
        expect(row.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(row);
      }
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(fixture.edit).not.toHaveBeenCalled();
    }
  },
);

it('copies a template with Ctrl D', async () => {
  const fixture = setup();
  render(<MessageTab />);
  const original = await screen.findByRole('option', {name: '차량 이동'});
  original.focus();
  fireEvent.keyDown(original, {key: 'd', code: 'KeyD', ctrlKey: true});
  await waitFor(() =>
    expect(fixture.current().value.templates).toHaveLength(2),
  );
  expect(fixture.current().value.templates[1]).toEqual({
    ...stored,
    id: newId,
    name: '차량 이동 복사본',
  });
});

it('starts a new message on the preferred screen', async () => {
  const {targetDefaults} = useThemes.getState();
  onTestFinished(() => useThemes.setState({targetDefaults}));
  useThemes.setState({targetDefaults: {...targetDefaults, message: ['stage']}});
  const fixture = setup();
  render(<MessageTab />);
  await screen.findByRole('option', {name: '차량 이동'});
  fireEvent.click(button('새 메시지…'));
  fill('이름', '새 안내');
  fill('문구', '안내');
  fireEvent.click(button('만들기'));
  await waitFor(() =>
    expect(fixture.current().value.templates[1]?.targets).toEqual([STAGE_ID]),
  );
});

it('adds a validated template and selects it without sending', async () => {
  const fixture = setup();
  render(<MessageTab />);
  await screen.findByRole('option', {name: '차량 이동'});
  fireEvent.click(button('새 메시지…'));
  expect(screen.getByRole('dialog', {name: '새 메시지'})).toBeDefined();
  expect(button('만들기').getAttribute('aria-disabled')).toBe('true');
  const text = screen.getByRole('textbox', {name: '문구'});
  const confirm = {key: 'Enter', ctrlKey: true};
  fireEvent.keyDown(text, confirm);
  expect(fixture.edit).not.toHaveBeenCalled();
  fill('이름', '  새 안내  ');
  fill('문구', '  ');
  expect(
    screen.getByRole('textbox', {name: '문구'}).getAttribute('aria-invalid'),
  ).toBeNull();
  expect(button('만들기').getAttribute('aria-disabled')).toBe('true');
  fill('문구', '{이름} 안내석으로 와 주세요');
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes).toHaveLength(3);
  for (const box of boxes) fireEvent.click(box);
  expect(button('만들기').getAttribute('aria-disabled')).toBe('true');
  for (const box of boxes) fireEvent.click(box);
  expect(button('만들기').getAttribute('aria-disabled')).toBeNull();
  expect(fireEvent.keyDown(text, {key: 'Enter'})).toBe(true);
  fireEvent.keyDown(text, {...confirm, isComposing: true});
  expect(fixture.edit).not.toHaveBeenCalled();
  fireEvent.keyDown(text, confirm);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByRole('option', {name: '새 안내'}).getAttribute('aria-selected'),
  ).toBe('true');
  expect(fixture.current().value.templates[1]).toEqual({
    id: newId,
    name: '새 안내',
    text: '{이름} 안내석으로 와 주세요',
    icon: 'msg',
    targets: 'all',
    duration: null,
  });
  expect(fixture.send).not.toHaveBeenCalled();
});

it('edits only name and sentence, preserving defaults and unknown fields', async () => {
  const fixture = setup();
  render(<MessageTab />);
  await openRow('수정…');
  fill('이름', ' 바뀐 안내 ');
  fill('문구', '{차량} 이동해 주세요');
  fireEvent.click(button('확인'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(fixture.current().value).toEqual(
    expect.objectContaining({future: {root: true}}),
  );
  expect(fixture.current().value.templates[0]).toEqual({
    ...stored,
    name: '바뀐 안내',
    text: '{차량} 이동해 주세요',
  });
  expect(fixture.send).not.toHaveBeenCalled();
});

it('saves message target defaults', async () => {
  const fixture = setup();
  render(<MessageTab />);
  await openRow('수정…');
  const dialog = screen.getByRole('dialog', {name: '메시지 수정'});
  const targets = dialog.querySelector(
    '[role="group"][aria-label="보낼 화면"]',
  );
  if (!targets) throw new Error('Missing target controls');
  const boxes = targets.querySelectorAll('[role="checkbox"]');
  expect(boxes).toHaveLength(3);
  for (const box of boxes) {
    if (box.getAttribute('aria-checked') === 'false') {
      fireEvent.click(box);
    }
  }
  fireEvent.click(button('확인'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(fixture.current().value.templates[0]?.targets).toBe('all');
});

it('replays a message template deletion in 진행 without touching the sent message', async () => {
  const first = {...stored, id: newId, name: '안내'};
  const next = {
    ...stored,
    id: '00000000-0000-4000-8000-000000000023',
    name: '공지',
  };
  const initial = [first, stored, next];
  const fixture = setup(initial);
  undoTimeline.showTab('show');
  onTestFinished(() => {
    undoTimeline.forget(settingsDeleteHistory(fixture.api, 'messages'));
    undoTimeline.showTab('prep');
  });
  fixture.live({
    layers: {
      ...emptyLayers(),
      message: {
        messageId: newId,
        text: 'Sent message',
        items: [
          {
            messageId: newId,
            text: 'Sent message',
            targets: 'all',
            excludedTargets: [],
            startedAt: Date.now(),
            expiresAt: null,
          },
        ],
      },
    },
  });
  render(<MessageTab />);
  const row = await screen.findByRole('option', {name: '차량 이동'});
  fireEvent.keyDown(row, {key: 'F10', shiftKey: true});
  fireEvent.click(screen.getByRole('menuitem', {name: '삭제'}));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() =>
    expect(fixture.current().value.templates).toEqual([first, next]),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('option', {name: next.name}),
    ),
  );
  const list = screen.getByRole('listbox', {name: '메시지'});
  fireEvent.keyDown(list, {key: 'z', code: 'KeyZ', ctrlKey: true});
  await waitFor(() =>
    expect(fixture.current().value.templates).toEqual(initial),
  );
  expect(screen.getAllByRole('option')[1]).toBe(
    screen.getByRole('option', {name: stored.name}),
  );
  fireEvent.keyDown(list, {key: 'y', code: 'KeyY', ctrlKey: true});
  await waitFor(() =>
    expect(fixture.current().value.templates).toEqual([first, next]),
  );
  expect(screen.getByText('Sent message')).toBeDefined();
  expect(fixture.send).not.toHaveBeenCalled();
});

it('keeps an applied addition with a disk warning and prevents duplicate clicks', async () => {
  const fixture = setup();
  const apply = fixture.edit.getMockImplementation();
  if (!apply) throw new Error('Missing edit implementation');
  fixture.edit.mockImplementation(async edit => {
    await apply(edit);
    return {
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: 'messages', revision: 2},
        unchangedFiles: ['messages.json'],
      },
    };
  });
  render(<MessageTab onProblem={fixture.problem} />);
  await screen.findByRole('option', {name: '차량 이동'});
  fireEvent.click(button('새 메시지…'));
  fill('이름', '새 안내');
  fill('문구', '안내석으로 와 주세요');
  fireEvent.click(button('만들기'));
  fireEvent.click(button('만들기'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(fixture.edit).toHaveBeenCalledOnce();
  expect(fixture.current().value.templates).toHaveLength(2);
  expect(fixture.problem).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({title: '메시지를 저장할 수 없습니다.'}),
  );
  expect(await pendingWritesOf(fixture.api).flush()).toBe(true);
});

it('keeps a refused edit open and reports its failure', async () => {
  const fixture = setup();
  fixture.edit.mockResolvedValue({
    ok: false,
    error: {reason: 'saves-full', message: 'Invented refusal'},
  });
  render(<MessageTab onProblem={fixture.problem} />);
  await openRow('수정…');
  fill('이름', '새 이름');
  fireEvent.click(button('확인'));
  await waitFor(() => expect(fixture.problem).toHaveBeenCalledOnce());
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(fixture.current().value.templates[0]).toEqual(stored);
  expect(fixture.log).toHaveBeenCalledOnce();
});

it('finishes an in-flight write after unmount without reporting to the old tab', async () => {
  const fixture = setup();
  const reply = deferred<EditResult>();
  fixture.edit.mockReturnValueOnce(reply.promise);
  const view = render(<MessageTab onProblem={fixture.problem} />);
  await openRow('수정…');
  fill('이름', '새 이름');
  fireEvent.click(button('확인'));
  await waitFor(() => expect(fixture.edit).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => {
    reply.resolve({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented failure',
        applied: {id: 'messages', revision: 2},
        unchangedFiles: ['messages.json'],
      },
    });
  });
  expect(await pendingWritesOf(fixture.api).flush()).toBe(true);
  expect(fixture.count()).toBe(0);
  expect(fixture.problem).not.toHaveBeenCalled();
});

it('keeps the deferred read and write inside the close gate', async () => {
  const fixture = setup();
  const read = deferred<ReturnType<typeof messageDocument>>();
  fixture.get.mockReturnValueOnce(read.promise);
  const editing = saveMessageEdit(fixture.api, {
    kind: 'update',
    id: fixture.item.id,
    fields: {name: '새 이름', text: '안내'},
  });
  const flushed = vi.fn();
  const flush = pendingWritesOf(fixture.api)
    .flush()
    .then(result => {
      flushed(result);
      return result;
    });
  await Promise.resolve();
  expect(flushed).not.toHaveBeenCalled();
  read.resolve(messageDocument());
  await editing;
  expect(await flush).toBe(true);
  expect(fixture.edit).toHaveBeenCalledOnce();
  await expect(
    saveMessageEdit(fixture.api, {kind: 'delete', id: fixture.item.id}),
  ).rejects.toThrow('closing');
  expect(fixture.get).toHaveBeenCalledOnce();
});

it('rebases an edit on the latest document and stops after two stale answers', async () => {
  const fixture = setup();
  const latest = messageDocument(
    [{...stored, duration: 120, future: {keep: 'new'}}],
    8,
  );
  fixture.get
    .mockResolvedValueOnce(messageDocument())
    .mockResolvedValueOnce(latest);
  fixture.edit.mockResolvedValueOnce({
    ok: false,
    error: {reason: 'stale', message: 'Invented race'},
  });
  const fields = {name: '새 이름', text: '안내'};
  await saveMessageEdit(fixture.api, {
    kind: 'update',
    id: fixture.item.id,
    fields,
  });
  expect(fixture.edit.mock.calls[1]?.[0]).toMatchObject({
    baseRevision: 8,
    value: {
      templates: [{...stored, ...fields, duration: 120, future: {keep: 'new'}}],
    },
  });
  fixture.edit.mockClear().mockResolvedValue({
    ok: false,
    error: {reason: 'stale', message: 'Still stale'},
  });
  await expect(
    saveMessageEdit(fixture.api, {kind: 'delete', id: fixture.item.id}),
  ).rejects.toThrow('Still stale');
  expect(fixture.edit).toHaveBeenCalledTimes(2);
});

it('refuses invalid fields, read-only files, missing targets, and additions at the cap', async () => {
  const fixture = setup();
  for (const fields of [
    {name: '', text: '안내'},
    {name: 'x'.repeat(257), text: '안내'},
    {name: '안내', text: ''},
    {name: '안내', text: 'x'.repeat(4001)},
  ]) {
    await expect(
      saveMessageEdit(fixture.api, {
        kind: 'update',
        id: fixture.item.id,
        fields,
      }),
    ).rejects.toThrow('Invalid');
  }
  fixture.get.mockResolvedValueOnce({...messageDocument(), access: 'readOnly'});
  await expect(
    saveMessageEdit(fixture.api, {kind: 'delete', id: fixture.item.id}),
  ).rejects.toThrow('cannot be edited');
  fixture.get.mockResolvedValueOnce(messageDocument([]));
  await expect(
    saveMessageEdit(fixture.api, {
      kind: 'update',
      id: fixture.item.id,
      fields: {name: '안내', text: '안내'},
    }),
  ).rejects.toThrow('no longer exists');
  fixture.get.mockResolvedValueOnce(
    messageDocument(
      Array.from({length: MAX_MESSAGE_TEMPLATES}, (_, i) => ({
        ...stored,
        id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`,
      })),
    ),
  );
  await expect(
    saveMessageEdit(fixture.api, {
      kind: 'add',
      item: newMessageTemplate({name: '안내', text: '안내'}),
    }),
  ).rejects.toThrow('full');
  expect(fixture.edit).not.toHaveBeenCalled();
  await saveMessageEdit(fixture.api, {
    kind: 'update',
    id: fixture.item.id,
    fields: {name: 'x'.repeat(256), text: 'x'.repeat(4000)},
  });
  expect(fixture.edit).toHaveBeenCalledOnce();
});

it('opens the editor on double click and cancels changes', async () => {
  const fixture = setup();
  render(<MessageTab />);
  fireEvent.doubleClick(await screen.findByRole('option', {name: '차량 이동'}));
  fill('이름', '새 이름');
  fireEvent.click(button('취소'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(fixture.edit).not.toHaveBeenCalled();
});

it('opens the row menu from its button', async () => {
  setup();
  render(<MessageTab />);
  fireEvent.click(await screen.findByRole('button', {name: '메시지 메뉴'}));
  expect(screen.getByRole('menuitem', {name: '수정…'})).toBeDefined();
  expect(screen.getByRole('menuitem', {name: '삭제'})).toBeDefined();
});
