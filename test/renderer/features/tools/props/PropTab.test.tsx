import {useThemes} from '@renderer/platform/documents/themes';
import {MAIN_ID, CAPTIONS_ID, STAGE_ID} from '@fixtures/core/screenDocuments';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {fontFamilyFixture} from '@fixtures/core/fontCatalog';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {afterEach, expect, it, onTestFinished, vi} from 'vitest';
import {parseMediaDocument} from '@core/schema/media/mediaEdit';
import {PropTab} from '@renderer/features/tools/props/PropTab';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';
import {deferred} from '@fixtures/renderer/features/tools/quickTesting';
import type {EditResult} from '@core/schema/services/contentEdit';

const id = '00000000-0000-4000-8000-000000000001';
const image = '00000000-0000-4000-8000-000000000002';
const media = parseMediaDocument({
  name: 'media',
  revision: 1,
  access: 'editable',
  value: {
    format: 'llmedia',
    schemaVersion: 1,
    items: [
      {id: image, name: '로고 그림', kind: 'image', file: 'image.png', size: 1},
    ],
    playlists: [],
    audioPlaylists: [],
  },
});
if (!media.ok) throw new Error('Invalid media fixture');
const mediaDocument = media.value;

function fixture() {
  const f = stageFixture([settingsDocument('props', {props: []})]);
  const api = window.llp;
  if (!api) throw new Error('Missing API fixture');
  window.llp = {
    ...api,
    fonts: {
      ...api.fonts,
      snapshot: async () => ({families: [fontFamilyFixture()], verified: true}),
    },
    media: {
      ...api.media,
      get: async () => mediaDocument,
      subscribe: () => () => undefined,
    },
  };
  f.edit.mockResolvedValue({ok: true, value: {id: 'props', revision: 2}});
  return f;
}

afterEach(() => {
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});

it('loads timer choices on opening the editor and releases them on cancel', async () => {
  const f = fixture();
  render(<PropTab />);
  const add = await screen.findByRole('button', {name: '새 그래픽…'});
  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  const idle = f.count();
  expect(f.get).not.toHaveBeenCalledWith({name: 'timers'});
  fireEvent.click(add);
  const insert = screen.getByRole('button', {name: '값 넣기'});
  await waitFor(() =>
    expect(insert.getAttribute('aria-disabled')).not.toBe('true'),
  );
  fireEvent.click(insert);
  fireEvent.click(screen.getByRole('menuitem', {name: '예배 시작'}));
  expect(
    screen.getByRole<HTMLTextAreaElement>('textbox', {name: '문구'}).value,
  ).toBe('{예배 시작}');
  fireEvent.click(screen.getByRole('button', {name: '취소'}));
  expect(f.count()).toBe(idle);
});

it('adds a text prop with a target and sends a settings edit', async () => {
  const f = fixture();
  render(<PropTab />);
  const add = await screen.findByRole('button', {name: '새 그래픽…'});
  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  expect(screen.getByText('그래픽 없음')).toBeTruthy();
  fireEvent.click(add);
  fireEvent.change(screen.getByRole('textbox', {name: '이름'}), {
    target: {value: '안내'},
  });
  fireEvent.change(screen.getByRole('textbox', {name: '문구'}), {
    target: {value: '환영합니다'},
  });
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  fireEvent.click(
    await screen.findByRole('option', {name: fontFamilyFixture().label}),
  );
  const color = screen.getByRole('textbox', {name: '글자색'});
  fireEvent.change(color, {
    target: {value: '#123456'},
  });
  fireEvent.blur(color);
  const size = screen.getByRole('spinbutton', {name: '크기'});
  fireEvent.change(size, {target: {value: '72'}});
  fireEvent.blur(size);
  fireEvent.click(screen.getByRole('button', {name: '만들기'}));
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  const request = f.edit.mock.calls[0]?.[0];
  if (request?.name !== 'props') {
    throw new Error('Missing prop edit');
  }
  expect(request.value.props[0]).toMatchObject({
    name: '안내',
    targets: [MAIN_ID, CAPTIONS_ID],
    content: {
      kind: 'text',
      text: '환영합니다',
      style: {font: fontFamilyFixture().family, size: 72, color: '#123456'},
    },
  });
});

it('keeps graphic shortcuts out of the name field', async () => {
  const f = fixture();
  f.documents.set(
    'props',
    settingsDocument('props', {
      props: [
        {id, name: '로고', content: {kind: 'image', media: image}, targets: []},
      ],
    }),
  );
  render(
    <div data-workspace-layout="show">
      <PropTab />
    </div>,
  );
  fireEvent.contextMenu(await screen.findByRole('option', {name: '로고'}));
  fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
  const field = await screen.findByRole('textbox', {name: '그래픽 이름'});
  expect(field.closest('[role="option"]')).not.toBeNull();
  for (const key of ['Delete', 'ArrowDown', ' ', 'F1']) {
    fireEvent.keyDown(field, {key});
    expect(document.activeElement).toBe(field);
  }
  expect(f.edit).not.toHaveBeenCalled();
  fireEvent.keyDown(field, {key: 'Escape'});
  expect(screen.getByRole('option', {name: '로고'})).toBeDefined();
});

it('deletes from the keyboard menu without a dialog and routes undo to the same history', async () => {
  const f = fixture();
  f.documents.set(
    'props',
    settingsDocument('props', {
      props: [
        {id, name: '로고', content: {kind: 'image', media: image}, targets: []},
      ],
    }),
  );
  render(
    <div data-workspace-layout="show">
      <PropTab />
    </div>,
  );
  const tile = await screen.findByRole('option', {name: '로고'});
  expect(screen.queryByText('그래픽 없음')).toBeNull();
  tile.focus();
  fireEvent.keyDown(tile, {key: 'ContextMenu'});
  fireEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const list = screen.getByRole('listbox');
  expect(document.activeElement?.contains(list)).toBe(true);
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 'z',
    code: 'KeyZ',
    ctrlKey: true,
  });
  await waitFor(() =>
    expect(f.edit).toHaveBeenCalledWith({
      type: 'settings.undoDelete',
      name: 'delete-history',
      area: 'props',
      expectedRevision: 2,
    }),
  );
});

it('adds an image prop on the preferred screen after choosing an image', async () => {
  const {targetDefaults} = useThemes.getState();
  onTestFinished(() => useThemes.setState({targetDefaults}));
  useThemes.setState({targetDefaults: {...targetDefaults, graphic: ['stage']}});
  const f = fixture();
  render(<PropTab />);
  const add = await screen.findByRole('button', {name: '새 그래픽…'});
  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  fireEvent.click(add);
  fireEvent.change(screen.getByRole('textbox', {name: '이름'}), {
    target: {value: '로고'},
  });
  fireEvent.click(screen.getByRole('button', {name: '내용'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '이미지'}));
  const save = screen.getByRole('button', {name: '만들기'});
  expect(save.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '이미지'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '로고 그림'}));
  fireEvent.click(save);
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  const request = f.edit.mock.calls[0]?.[0];
  if (request?.name !== 'props') {
    throw new Error('Missing prop edit');
  }
  expect(request.value.props[0]?.targets).toEqual([STAGE_ID]);
  expect(request.value.props[0]?.content).toEqual({
    kind: 'image',
    media: image,
  });
});

it('locks every draft control until an outstanding save finishes', async () => {
  const f = fixture();
  const pending = deferred<EditResult>();
  f.edit.mockReturnValueOnce(pending.promise);
  render(<PropTab />);
  const add = await screen.findByRole('button', {name: '새 그래픽…'});
  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  fireEvent.click(add);
  fireEvent.change(screen.getByRole('textbox', {name: '이름'}), {
    target: {value: '로고'},
  });
  fireEvent.click(screen.getByRole('button', {name: '내용'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '이미지'}));
  fireEvent.click(screen.getByRole('button', {name: '이미지'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '로고 그림'}));
  const target = screen.getByRole('checkbox', {name: '회중 화면'});
  expect(target.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '만들기'}));
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  expect(
    screen.getByRole('textbox', {name: '이름'}).hasAttribute('readonly'),
  ).toBe(true);
  for (const name of ['내용', '이미지']) {
    expect(
      screen.getByRole('button', {name}).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', {name}));
  }
  expect(target.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(target);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(
    screen
      .getByRole('checkbox', {name: '회중 화면'})
      .getAttribute('aria-checked'),
  ).toBe('true');
  pending.resolve({ok: true, value: {id: 'props', revision: 2}});
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('opens disabled editing commands on a read-only prop list', async () => {
  const f = fixture();
  const document = settingsDocument('props', {
    props: [
      {id, name: '로고', content: {kind: 'image', media: image}, targets: []},
    ],
  });
  f.documents.set('props', {...document, access: 'readOnly'});
  render(<PropTab />);
  fireEvent.contextMenu(await screen.findByRole('option', {name: '로고'}));
  expect(screen.getByRole('menu', {name: '그래픽'})).toBeDefined();
  const output = screen.getByRole('menuitem', {name: '출력 전환'});
  expect(output.getAttribute('aria-disabled')).not.toBe('true');
  for (const row of screen.getAllByRole('menuitem')) {
    if (row === output) continue;
    expect(row.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(row);
  }
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(f.edit).not.toHaveBeenCalled();
});
