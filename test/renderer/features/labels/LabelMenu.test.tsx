import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {editorFixture} from '@fixtures/renderer/features/songs/editorFixture';
import {hoverForTooltip} from '@fixtures/renderer/ui/tooltipTesting';
import {LabelCatalog} from '@renderer/features/labels/labelCatalog';
import {LabelMenu} from '@renderer/features/labels/LabelMenu';
import {useCommandShortcuts} from '@renderer/ui/keys/commandDispatcher';

const chosen: Array<string | undefined> = [];

function Labelled({store}: {readonly store: LabelCatalog}): JSX.Element {
  const [label, setLabel] = useState<string | undefined>('1절');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-label={`${label ?? '이름표 없음'} 1`}
        onClick={event => setAnchor(event.currentTarget)}
      />
      <textarea aria-label="가사" />
      {anchor === null ? null : (
        <LabelMenu
          store={store}
          anchor={anchor}
          selected={label}
          onChoose={name => {
            chosen.push(name);
            setLabel(name);
          }}
          onClose={restore => {
            setAnchor(null);
            if (restore) anchor.focus();
          }}
        />
      )}
    </>
  );
}

async function editorSetup(fixture = editorFixture()) {
  chosen.length = 0;
  window.llp = fixture.api;
  const store = new LabelCatalog(fixture.api, vi.fn());
  onTestFinished(() => {
    store.dispose();
    delete window.llp;
  });
  await waitFor(() => expect(store.getSnapshot().labels).not.toBeNull());
  render(<Labelled store={store} />);
  return {...fixture, user: userEvent.setup()};
}

function lyrics() {
  return screen.getByRole('textbox', {name: '가사'});
}

async function openMenu(user: Awaited<ReturnType<typeof editorSetup>>['user']) {
  await user.click(screen.getByRole('button', {name: '1절 1'}));
  return screen.getByRole('menu', {name: '이름표'});
}

async function openManager(
  user: Awaited<ReturnType<typeof editorSetup>>['user'],
) {
  await openMenu(user);
  await user.click(screen.getByRole('menuitem', {name: '이름표 관리…'}));
  return screen.getByRole('dialog', {name: '이름표 관리'});
}

describe('label menu', () => {
  it.each([false, true])(
    'shows the full name only when cut (%s)',
    async cut => {
      const {user} = await editorSetup();
      const menu = await openMenu(user);
      const name = within(menu).getByText('1절');
      Object.defineProperties(name, {
        clientWidth: {value: 60},
        scrollWidth: {value: cut ? 80 : 60},
      });
      expect((await hoverForTooltip(name))?.textContent).toBe(
        cut ? '1절' : undefined,
      );
    },
  );

  it('points only to a matching label as the name changes', async () => {
    const {user} = await editorSetup();
    const menu = await openMenu(user);
    const input = within(menu).getByRole('textbox', {name: '이름 적기'});
    const row = within(menu).getByRole('menuitemradio', {name: '1절'});
    fireEvent.input(input, {target: {value: '1절 '}});
    expect(row.dataset.pointed).toBe('true');
    fireEvent.input(input, {target: {value: 'new name'}});
    expect(within(menu).queryByRole('menuitemradio', {name: '1절'})).toBeNull();
    fireEvent.input(input, {target: {value: '1절'}});
    fireEvent.keyDown(input, {key: 'Enter'});
    expect(chosen).toEqual(['1절']);
  });

  it('recalculates automatic columns when the list is filtered', async () => {
    const fixture = editorFixture();
    const catalog = fixture.labels();
    vi.spyOn(fixture.api.settings, 'get').mockResolvedValue({
      ...catalog,
      value: {
        ...catalog.value,
        labels: Array.from({length: 18}, (_, index) => ({
          name: `Label ${index}`,
          color: 'none' as const,
        })),
      },
    });
    const {user} = await editorSetup(fixture);
    const menu = await openMenu(user);
    expect(
      menu.querySelector('[data-columns]')?.getAttribute('data-columns'),
    ).toBe('2');
    fireEvent.input(within(menu).getByRole('textbox', {name: '이름 적기'}), {
      target: {value: 'Label 17'},
    });
    expect(
      menu.querySelector('[data-columns]')?.getAttribute('data-columns'),
    ).toBe('1');
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2);
  });

  it('keeps an explicit column choice when filtering', async () => {
    const fixture = editorFixture();
    const catalog = fixture.labels();
    vi.spyOn(fixture.api.settings, 'get').mockResolvedValue({
      ...catalog,
      value: {...catalog.value, menuColumns: '3'},
    });
    const {user} = await editorSetup(fixture);
    const menu = await openMenu(user);
    fireEvent.input(within(menu).getByRole('textbox', {name: '이름 적기'}), {
      target: {value: '후렴'},
    });
    expect(
      menu.querySelector('[data-columns]')?.getAttribute('data-columns'),
    ).toBe('3');
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2);
  });

  it('opens the manager without arming a global rename and tabs into the first name', async () => {
    const {user, labels, labelEdits} = await editorSetup();
    const dialog = await openManager(user);
    expect(document.activeElement).toBe(dialog);
    for (const field of within(dialog).getAllByRole('textbox')) {
      if (!(field instanceof HTMLInputElement)) {
        throw Error('Missing name input');
      }
      expect(field.selectionStart).toBe(field.selectionEnd);
    }
    await user.keyboard('x');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(labels().value.labels[0]?.name).toBe('1절');
    expect(labelEdits).toHaveLength(0);
    await user.tab();

    expect(document.activeElement).toBe(
      within(dialog).getByRole('textbox', {name: '1절 이름'}),
    );
  });

  it('saves a keyboard reorder and uses catalog order in the label menu', async () => {
    const {user, labels, labelEdits} = await editorSetup();
    const dialog = await openManager(user);
    const handle = within(dialog).getByRole('button', {name: '후렴 순서 이동'});
    handle.focus();
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    await waitFor(() =>
      expect(labels().value.labels.map(label => label.name)).toEqual([
        '후렴',
        '1절',
      ]),
    );
    expect(document.activeElement).toBe(handle);
    expect(labelEdits).toHaveLength(1);
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(labelEdits).toHaveLength(1);
    await user.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ?? dialog,
    );
    const menu = await openMenu(user);
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map(row => row.textContent),
    ).toEqual(['이름표 없음', '후렴', '1절']);
  });

  it('drags only from the grip, marks the insertion, and saves the drop', async () => {
    const {user, labels, labelEdits} = await editorSetup();
    const dialog = await openManager(user);
    const row = within(dialog).getByRole('group', {name: '1절'});
    const grip = within(dialog).getByRole('button', {name: '후렴 순서 이동'});
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-llp-label'],
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: '',
      dropEffect: '',
    };
    expect(row.draggable).toBe(false);
    expect(grip.draggable).toBe(true);
    expect(fireEvent.dragStart(grip, {dataTransfer})).toBe(true);
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 400, 30),
    );
    fireEvent.dragOver(row, {dataTransfer, clientY: 1});
    expect(row.getAttribute('data-drop')).toBe('before');
    fireEvent.drop(row, {dataTransfer, clientY: 1});
    await waitFor(() => expect(labels().value.labels[0]?.name).toBe('후렴'));
    expect(labelEdits).toHaveLength(1);
    expect(row.getAttribute('data-drop')).toBeNull();
  });

  it('releases shortcuts when the portaled manager closes mid-drag', async () => {
    const {user} = await editorSetup();
    const ran: string[] = [];
    const owner = renderHook(() =>
      useCommandShortcuts([
        {id: 'library.newSong', run: () => ran.push('new')},
      ]),
    );
    const dialog = await openManager(user);
    const grip = within(dialog).getByRole('button', {name: '1절 순서 이동'});
    fireEvent.dragStart(grip, {
      dataTransfer: {setData: vi.fn(), effectAllowed: ''},
    });
    fireEvent.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ?? dialog,
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', {name: '이름표 관리'})).toBeNull(),
    );
    const menu = screen.getByRole('menu', {name: '이름표'});
    fireEvent.blur(menu, {relatedTarget: document.body});
    await waitFor(() =>
      expect(screen.queryByRole('menu', {name: '이름표'})).toBeNull(),
    );
    fireEvent.keyDown(document.body, {key: 'n', code: 'KeyN', ctrlKey: true});
    expect(ran).toEqual(['new']);
    owner.unmount();
  });

  it('only offers selection and the single manager without row context menus', async () => {
    const {user} = await editorSetup();
    const menu = await openMenu(user);
    expect(menu.getAttribute('data-check-column')).toBe('true');
    expect(
      [...menu.querySelectorAll('[role^="menuitem"], [role="separator"]')].map(
        row =>
          row.getAttribute('role') === 'separator' ? '|' : row.textContent,
      ),
    ).toEqual(['이름표 없음', '|', '1절', '후렴', '|', '이름표 관리…']);
    const row = within(menu).getByRole('menuitemradio', {name: '1절'});
    fireEvent.contextMenu(row);
    fireEvent.keyDown(row, {key: 'F10', shiftKey: true});
    fireEvent.keyDown(row, {key: 'ContextMenu'});
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(row.hasAttribute('aria-haspopup')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows editable names, accessible palettes, and only add and close footer actions', async () => {
    const {user, labels} = await editorSetup();
    const dialog = await openManager(user);
    expect(screen.queryByRole('menu', {name: '이름표'})).toBeNull();
    for (const label of labels().value.labels) {
      const row = within(dialog).getByRole('group', {name: label.name});
      expect(
        within(row).getByRole('textbox', {name: `${label.name} 이름`}),
      ).toHaveProperty('value', label.name);
      expect(
        within(row).getByRole('button', {name: `${label.name} 색…`}),
      ).toBeDefined();
      expect(within(row).queryByText(`${label.name} 색`)).toBeNull();
    }
    expect(within(dialog).queryByRole('button', {name: '확인'})).toBeNull();
    expect(within(dialog).queryByRole('button', {name: '취소'})).toBeNull();
    expect(within(dialog).getAllByRole('button', {name: '닫기'})).toHaveLength(
      2,
    );
    await user.click(within(dialog).getByRole('button', {name: '새 이름표'}));
    await waitFor(() =>
      expect(labels().value.labels.at(-1)?.name).toBe('새 이름표'),
    );
    const field = screen.getByRole('textbox', {name: '새 이름표 이름'});
    expect(document.activeElement).toBe(field);
    expect(field).toHaveProperty('selectionStart', 0);
    await user.keyboard('끝{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('textbox', {name: '끝 이름'})).toHaveProperty(
        'value',
        '끝',
      ),
    );
    await user.click(screen.getByRole('button', {name: '새 이름표'}));
    await waitFor(() =>
      expect(screen.getByRole('textbox', {name: '새 이름표 이름'})).toBe(
        document.activeElement,
      ),
    );
    await user.click(screen.getByRole('button', {name: '새 이름표'}));
    await waitFor(() =>
      expect(screen.getByRole('textbox', {name: '새 이름표 2 이름'})).toBe(
        document.activeElement,
      ),
    );
    expect(labels().value.labels.at(-1)).toEqual({
      name: '새 이름표 2',
      color: 'none',
    });
  });

  it('renames globally on Enter and blur, preserving the field for further edits', async () => {
    const {user, labelEdits, documents} = await editorSetup();
    await openManager(user);
    let field = screen.getByRole('textbox', {name: '1절 이름'});
    expect((await hoverForTooltip(field))?.textContent).toBe(undefined);
    vi.useRealTimers();
    await user.clear(field);
    await user.type(field, '새 절{Enter}');
    await waitFor(() =>
      expect(labelEdits.at(-1)).toMatchObject({
        type: 'labels.rename',
        from: '1절',
        to: '새 절',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('textbox', {name: '새 절 이름'})).toHaveProperty(
        'readOnly',
        false,
      ),
    );
    for (const document of documents.values()) {
      expect(document.song.slides[0]?.label).toBe('새 절');
    }
    field = screen.getByRole('textbox', {name: '새 절 이름'});
    await user.clear(field);
    await user.type(field, '다음 절');
    await user.tab();
    await waitFor(() =>
      expect(labelEdits.at(-1)).toMatchObject({
        type: 'labels.rename',
        from: '새 절',
        to: '다음 절',
      }),
    );
    expect(screen.getByRole('dialog', {name: '이름표 관리'})).toBeDefined();
  });

  it('rejects duplicates, ignores Alt+Enter, and cancels a name draft with Escape', async () => {
    const {user, labelEdits} = await editorSetup();
    await openManager(user);
    const field = screen.getByRole('textbox', {name: '1절 이름'});
    await user.clear(field);
    await user.type(field, '후렴{Enter}');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(labelEdits).toHaveLength(0);
    await user.clear(field);
    await user.type(field, '새 절');
    fireEvent.keyDown(field, {key: 'Enter', altKey: true});
    expect(labelEdits).toHaveLength(0);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('textbox', {name: '1절 이름'})).toHaveProperty(
      'value',
      '1절',
    );
    expect(screen.getByRole('dialog', {name: '이름표 관리'})).toBeDefined();
  });

  it('applies shared colors without changing legacy keys or assigning newly created labels', async () => {
    const {user, labels} = await editorSetup();
    const dialog = await openManager(user);
    await user.click(within(dialog).getByRole('button', {name: '1절 색…'}));
    const colors = screen.getByRole('radiogroup', {name: '1절 색'});
    expect(within(colors).getAllByRole('radio')).toHaveLength(9);
    expect(
      (await hoverForTooltip(within(colors).getByRole('radio', {name: '초록'})))
        ?.textContent,
    ).toBe('초록');
    vi.useRealTimers();
    await user.click(within(colors).getByRole('radio', {name: '초록'}));
    await waitFor(() =>
      expect(labels().value.labels[0]?.color).toBe('#8FBF7A'),
    );
    expect(labels().value.labels[1]?.key).toBe('KeyC');
    await user.click(screen.getByRole('button', {name: '새 이름표'}));
    await waitFor(() => expect(labels().value.labels).toHaveLength(3));
    expect(chosen).toEqual([]);
  });

  it('saves a dirty name before applying a color with the same click', async () => {
    const {user, labels} = await editorSetup();
    const dialog = await openManager(user);
    const field = screen.getByRole('textbox', {name: '1절 이름'});
    await user.clear(field);
    await user.type(field, '새 절');
    await user.click(within(dialog).getByRole('button', {name: '1절 색…'}));
    await user.click(
      within(
        await screen.findByRole('radiogroup', {name: '새 절 색'}),
      ).getByRole('radio', {name: '초록'}),
    );
    await waitFor(() =>
      expect(labels().value.labels[0]).toMatchObject({
        name: '새 절',
        color: '#8FBF7A',
      }),
    );
  });

  it('keeps an invalid name open and saves its correction before closing', async () => {
    const {user, labels} = await editorSetup();
    const dialog = await openManager(user);
    const field = screen.getByRole('textbox', {name: '1절 이름'});
    await user.clear(field);
    await user.type(field, '후렴');
    await user.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ??
        document.body,
    );
    expect(screen.getByRole('dialog', {name: '이름표 관리'})).toBe(dialog);
    expect(labels().value.labels[0]?.name).toBe('1절');
    await user.clear(field);
    await user.type(field, '끝 절');
    await user.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ??
        document.body,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(labels().value.labels[0]?.name).toBe('끝 절');
  });

  it('deletes labels immediately, preserves song references, and can undo and redo', async () => {
    const {user, labels} = await editorSetup();
    const dialog = await openManager(user);
    const remove = within(dialog).getByRole('button', {name: '1절 삭제'});
    expect((await hoverForTooltip(remove))?.textContent).toBe('1절 삭제');
    vi.useRealTimers();
    await user.click(remove);
    await waitFor(() => expect(labels().value.labels).toHaveLength(1));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(chosen).toEqual([]);
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(labels().value.labels).toHaveLength(2));
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', {name: '1절 순서 이동'}),
      );
    });
    await user.keyboard('{Control>}y{/Control}');
    await waitFor(() => expect(labels().value.labels).toHaveLength(1));
    await user.click(screen.getByRole('button', {name: '후렴 삭제'}));
    await waitFor(() => expect(labels().value.labels).toHaveLength(0));
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ??
        document.body,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', {name: '이름표 관리…'}),
    );
  });

  it('allows selection while protecting every control of a read-only catalog', async () => {
    const fixture = editorFixture();
    vi.spyOn(fixture.api.settings, 'get').mockResolvedValue({
      ...fixture.labels(),
      access: 'readOnly',
    });
    const {user} = await editorSetup(fixture);
    const dialog = await openManager(user);
    for (const field of within(dialog).getAllByRole('textbox')) {
      expect(field).toHaveProperty('readOnly', true);
    }
    for (const label of fixture.labels().value.labels) {
      expect(
        within(dialog)
          .getByRole('button', {name: `${label.name} 색…`})
          .getAttribute('aria-disabled'),
      ).toBe('true');
      expect(
        within(dialog)
          .getByRole('button', {name: `${label.name} 순서 이동`})
          .getAttribute('aria-disabled'),
      ).toBe('true');
    }
    const add = within(dialog).getByRole('button', {name: '새 이름표'});
    expect(add.getAttribute('aria-disabled')).toBe('true');
    await user.click(add);
    await user.click(within(dialog).getByRole('button', {name: '1절 삭제'}));
    expect(fixture.labelEdits).toHaveLength(0);
    await user.click(
      within(dialog).getAllByRole('button', {name: '닫기'}).at(-1) ??
        document.body,
    );
    await user.click(screen.getByRole('menuitemradio', {name: '후렴'}));
    expect(chosen.at(-1)).toBe('후렴');
  });

  it('chooses and removes a label with keyboard navigation and restores focus', async () => {
    const {user} = await editorSetup();
    await openMenu(user);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(chosen.at(-1)).toBe('후렴');
    await user.click(screen.getByRole('button', {name: '후렴 1'}));
    await user.click(screen.getByRole('menuitemradio', {name: '이름표 없음'}));
    expect(chosen).toEqual(['후렴', undefined]);
  });

  it('selects the current name and moves between the box and first row', async () => {
    const {user} = await editorSetup();
    const menu = await openMenu(user);
    const input = within(menu).getByRole('textbox', {name: '이름 적기'});
    expect(document.activeElement).toBe(input);
    expect(input).toHaveProperty('value', '1절');
    expect(input).toHaveProperty('selectionStart', 0);
    expect(input).toHaveProperty('selectionEnd', 2);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(
      within(menu).getByRole('menuitemradio', {name: '이름표 없음'}),
    );
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(input);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(input);
  });

  it('uses the stored spelling and spacing after composition ends', async () => {
    const fixture = editorFixture();
    const catalog = fixture.labels();
    vi.spyOn(fixture.api.settings, 'get').mockResolvedValue({
      ...catalog,
      value: {
        ...catalog.value,
        labels: [{name: 'Verse One', color: 'none'}],
      },
    });
    const {user} = await editorSetup(fixture);
    await openMenu(user);
    await user.keyboard('  vERSE   one  ');
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Enter',
      isComposing: true,
    });
    expect(chosen).toEqual([]);
    await user.keyboard('{Enter}');
    expect(chosen).toEqual(['Verse One']);
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: 'Verse One 1'}),
    );
  });

  it('removes the label when the typed name is blank', async () => {
    const {user} = await editorSetup();
    await openMenu(user);
    await user.keyboard('  {Enter}');
    expect(chosen).toEqual([undefined]);
  });

  it('supports Escape and outside focus without taking it back', async () => {
    const {user} = await editorSetup();
    await openMenu(user);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '1절 1'}),
    );
    await openMenu(user);
    await user.click(lyrics());
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(lyrics());
  });
});

it('assigns a trimmed free name without creating a shared catalog entry', async () => {
  const {user, labels, labelEdits} = await editorSetup();
  const before = labels();
  await openMenu(user);
  await user.keyboard('  현장 반복  {Enter}');
  expect(chosen.at(-1)).toBe('현장 반복');
  expect(labels()).toEqual(before);
  expect(labelEdits).toHaveLength(0);
});
