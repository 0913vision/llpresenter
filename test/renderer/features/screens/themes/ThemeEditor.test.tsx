import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {JSX} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {SettingsDocument} from '@core/schema/app/settingsDocuments';
import {THEME_FILE_LIMITS, type ThemeFile} from '@core/schema/screens/theme';
import type {Themes} from '@core/schema/screens/themes';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {ThemeLeaveGuard} from '@renderer/features/screens/themes/saving/themeLeaveGuard';
import {useThemePanels} from '@renderer/features/screens/themes/useThemePanels';
import {probeCommand} from '@renderer/ui/keys/commandProbe';
import {useThemeRequest} from '@renderer/session/themeRequests';
import {useThemes} from '@renderer/platform/documents/themes';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {settingsDocument} from '@fixtures/core/settingsDocument';
import {
  templateDocument,
  templateEntries,
  pastDocument,
  serviceEntries,
} from '@fixtures/core/serviceList';
import {sampleSong} from '@fixtures/core/songs/blockFixtures';
import {slideOf} from '@fixtures/core/slides';
import {hasSlides} from '@core/schema/services/service';
import type {Notice} from '@renderer/ui/popups/notices';
import {themes, themeScreens} from '@fixtures/core/themeOutput';

const report = vi.fn<(notice: Notice) => void>();

function Harness({
  leaveGuard,
}: {
  readonly leaveGuard: ThemeLeaveGuard;
}): JSX.Element {
  const panels = useThemePanels(true, report, {leaveGuard});
  return (
    <>
      {panels.left}
      {panels.canvas}
      {panels.right}
      {panels.questions}
    </>
  );
}

async function setup() {
  let value: Themes = themes();
  let revision = 1;
  const listeners = new Set<(document: SettingsDocument) => void>();
  const document = () => settingsDocument('themes', value, revision);
  const api = mockLlpApi({
    settings: {
      get: ({name}) =>
        Promise.resolve(
          name === 'themes'
            ? document()
            : settingsDocument('screens', {screens: themeScreens}),
        ),
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      edit: edit => {
        if (edit.type !== 'settings.update' || edit.name !== 'themes') {
          return Promise.reject(new Error('Unexpected edit'));
        }
        value = edit.value;
        revision += 1;
        for (const listener of listeners) listener(document());
        return Promise.resolve({ok: true, value: {id: 'themes', revision}});
      },
    },
  });
  window.llp = api;
  const leaveGuard = new ThemeLeaveGuard();
  render(<Harness leaveGuard={leaveGuard} />);
  await screen.findByText('찬양 가사 (밝은 배경)');
  return {
    api,
    user: userEvent.setup(),
    leaveGuard,
    saved: (id: ThemeFile['id']) => value.themes.find(theme => theme.id === id),
    list: () => value,
  };
}

type User = Awaited<ReturnType<typeof setup>>['user'];

function themeRow(id: ThemeFile['id']): HTMLElement {
  const row = screen
    .getByRole('listbox', {name: '테마'})
    .querySelector<HTMLElement>(`[role="option"][data-value="${id}"]`);
  if (row === null) throw new Error(`No theme ${id}`);
  return row;
}
function elementRow(name: string | RegExp) {
  return within(screen.getByRole('listbox', {name: '요소'})).getByRole(
    'option',
    {
      name,
    },
  );
}
function elementRows() {
  return within(screen.getByRole('listbox', {name: '요소'})).getAllByRole(
    'option',
  );
}
function properties() {
  return within(screen.getByRole('region', {name: '테마 속성'}));
}
function save() {
  return screen.getByRole('button', {name: '저장'});
}

async function openTab(user: User, name: '디자인' | '화면' | '테마') {
  await user.click(properties().getByRole('tab', {name}));
}

async function overwrite(user: User) {
  await user.click(save());
  await user.click(await screen.findByRole('button', {name: '덮어쓰기'}));
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  useThemes.setState({themes: themes(), screens: themeScreens});
});
afterEach(() => {
  report.mockReset();
  delete window.llp;
});

describe('property history', () => {
  it('releases history commands when the mounted theme editor is hidden', async () => {
    const {user, size} = await sizeField();
    await user.keyboard('{ArrowUp}');
    const {container} = render(
      <main data-workspace-layout="prep" tabIndex={-1} />,
    );
    const surface = container.firstElementChild;
    expect(probeCommand('edit.undo', surface)).toEqual({found: false});
    expect(probeCommand('edit.redo', surface)).toEqual({found: false});
    surface?.setAttribute('data-workspace-layout', 'screens');
    expect(probeCommand('edit.undo', size)).toEqual({
      found: true,
      reason: undefined,
    });
  });

  async function sizeField() {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    await user.click(elementRow('내용'));
    const size = properties().getByRole('spinbutton', {name: '크기'});
    await user.click(size);
    return {user, size, start: Number(size.getAttribute('aria-valuenow'))};
  }

  it.each([1, 3])(
    'undoes %i quick steps at the caret and redoes them',
    async count => {
      const {user, size, start} = await sizeField();
      await user.keyboard('{ArrowUp}'.repeat(count));
      expect(size).toHaveProperty('value', String(start + count));
      expect(probeCommand('edit.undo', size)).toEqual({
        found: true,
        reason: undefined,
      });
      await user.keyboard('{Control>}z{/Control}');
      expect(size).toHaveProperty('value', String(start));
      expect(document.activeElement).toBe(size);
      await user.keyboard('{Control>}y{/Control}');
      expect(size).toHaveProperty('value', String(start + count));
      expect(document.activeElement).toBe(size);
    },
  );

  it('starts a separate step after a pause or a change of field', async () => {
    const {user, size, start} = await sizeField();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      fireEvent.keyDown(size, {key: 'ArrowUp'});
      clock.mockReturnValue(701);
      fireEvent.keyDown(size, {key: 'ArrowUp'});
      const spacing = properties().getByRole('spinbutton', {name: '줄 간격'});
      await user.click(spacing);
      fireEvent.keyDown(spacing, {key: 'ArrowUp'});
      await user.keyboard('{Control>}z{/Control}');
      expect(size).toHaveProperty('value', String(start + 2));
      await user.keyboard('{Control>}z{/Control}');
      expect(size).toHaveProperty('value', String(start + 1));
    } finally {
      clock.mockRestore();
    }
  });

  it('leaves draft undo native and undoes the Enter commit in place', async () => {
    const {user, size, start} = await sizeField();
    await user.clear(size);
    await user.type(size, '90');
    expect(
      fireEvent.keyDown(size, {key: 'z', code: 'KeyZ', ctrlKey: true}),
    ).toBe(true);
    await user.keyboard('{Enter}{Control>}z{/Control}');
    expect(size).toHaveProperty('value', String(start));
    expect(document.activeElement).toBe(size);
  });

  it('discards a draft before returning to the canvas for a nudge', async () => {
    const {user, size, start} = await sizeField();
    const x = properties().getByRole('spinbutton', {name: 'X'});
    const before = Number(x.getAttribute('aria-valuenow'));
    await user.clear(size);
    await user.keyboard('90{Escape}');
    expect(size).toHaveProperty('value', String(start));
    expect(document.activeElement).toBe(size);
    await user.keyboard('{Escape}');
    expect(
      document.activeElement?.closest('[data-canvas-element]'),
    ).toBeTruthy();
    await user.keyboard('{ArrowRight}');
    expect(Number(x.getAttribute('aria-valuenow'))).toBe(before + 1);
  });

  it('undoes a Select choice as soon as the menu closes', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    const select = properties().getByText('같은 테마');
    await user.click(select);
    await user.click(
      screen.getByRole('menuitemradio', {name: '찬양 가사 (밝은 배경)'}),
    );
    expect(properties().queryByText('같은 테마')).toBeNull();
    await user.keyboard('{Control>}z{/Control}');
    expect(properties().getByText('같은 테마')).toBeTruthy();
  });
});

describe('elements', () => {
  it('offers two sets of list controls only with bullets enabled', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(elementRow('가사'));
    expect(properties().queryByText('둘째 수준')).toBeNull();
    await user.click(properties().getByText('글머리 기호'));
    expect(properties().getByText('둘째 수준')).toBeTruthy();
    expect(properties().getByText('셋째 수준')).toBeTruthy();
    expect(properties().getAllByText('머리표')).toHaveLength(2);
    await user.click(properties().getByText('빈 원'));
    expect(screen.getByRole('menuitemradio', {name: '둥근 점'})).toBeTruthy();
    await user.click(screen.getByText('줄표'));
    expect(properties().getByText('줄표')).toBeTruthy();
  });
  it('aligns the selected frame against the canvas through the design inspector', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    await openTab(user, '디자인');
    const center = properties().getByRole('button', {name: '가운데 맞춤'});
    expect(center.getAttribute('aria-disabled')).toBe('true');
    await user.click(elementRow('제목'));
    expect(center.getAttribute('aria-disabled')).toBeNull();
    await user.click(center);
    await overwrite(user);
    await waitFor(() => {
      const layout = saved(BUILT_IN_THEME_IDS.notice)?.screens.audience;
      const title =
        layout?.mode === 'own'
          ? layout.elements.find(
              element =>
                element.kind === 'text' && element.content.includes('{제목}'),
            )
          : undefined;
      expect(title?.frame).toMatchObject({x: 190, w: 1540});
    });
  });

  it('changes a text and saves it only after asking', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(elementRow('가사'));
    const size = properties().getByRole('spinbutton', {name: '크기'});
    fireEvent.change(size, {target: {value: '90'}});
    fireEvent.blur(size);
    expect(saved(BUILT_IN_THEME_IDS.lyrics)).toEqual(
      themes().themes.find(theme => theme.id === BUILT_IN_THEME_IDS.lyrics),
    );
    await overwrite(user);
    await waitFor(() => {
      const layout = saved(BUILT_IN_THEME_IDS.lyrics)?.screens.audience;
      const text =
        layout?.mode === 'own'
          ? layout.elements.find(element => element.kind === 'text')
          : undefined;
      expect(text?.kind === 'text' ? text.style.size : undefined).toBe(90);
    });
    expect(save().getAttribute('aria-disabled')).toBe('true');
  });

  it('rejects large steps and undoes a size reduction with its steps', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.creed));
    await openTab(user, '화면');
    await user.click(properties().getByRole('button', {name: 'Capture 편집'}));
    await user.click(elementRow('본문'));
    const steps = properties().getByRole('textbox', {name: '크기 단계'});
    const size = properties().getByRole('spinbutton', {name: '크기'});
    expect(steps).toHaveProperty('value', '48');
    await user.clear(steps);
    await user.type(steps, '60');
    expect(steps.getAttribute('aria-invalid')).toBe('true');
    await user.keyboard('{Enter}');
    expect(steps).toHaveProperty('value', '48');
    await user.clear(size);
    await user.type(size, '70{Enter}');
    expect(steps).toHaveProperty('value', '48');
    await user.clear(steps);
    await user.type(steps, '60, 48{Enter}');
    await user.clear(size);
    await user.type(size, '50{Enter}');
    expect(steps).toHaveProperty('value', '48');
    await user.keyboard('{Control>}z{/Control}');
    expect(size).toHaveProperty('value', '70');
    expect(steps).toHaveProperty('value', '60, 48');
  });

  it('keeps the 긴 글 settings of a text as typed and saves them', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(elementRow('가사'));
    const steps = properties().getByRole('textbox', {name: '크기 단계'});
    await user.click(steps);
    await user.clear(steps);
    await user.type(steps, '50, 70, 60, 70{Enter}');
    expect(steps).toHaveProperty('value', '70, 60, 50');
    await user.click(properties().getByRole('checkbox', {name: '최대 줄 수'}));
    const balance = properties().getByRole('checkbox', {name: '줄 고르게'});
    const balanced =
      balance instanceof HTMLInputElement
        ? balance.checked
        : balance.getAttribute('aria-checked') === 'true';
    await user.click(balance);
    await overwrite(user);
    await waitFor(() => {
      const layout = saved(BUILT_IN_THEME_IDS.lyrics)?.screens.audience;
      const text =
        layout?.mode === 'own'
          ? layout.elements.find(element => element.kind === 'text')
          : undefined;
      expect(text).toMatchObject({fit: {sizes: [70, 60, 50], rows: 2}});
      expect(text?.kind === 'text' ? text.wrap : undefined).toBe(
        balanced ? undefined : 'balance',
      );
    });
  });

  it('takes a 긴 글 setting away again, leaving nothing to save', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(elementRow('가사'));
    const rows = () => properties().getByRole('checkbox', {name: '최대 줄 수'});
    await user.click(rows());
    expect(
      properties().getByRole('spinbutton', {name: '최대 줄 수'}),
    ).toBeTruthy();
    await user.click(rows());
    expect(
      properties().queryByRole('spinbutton', {name: '최대 줄 수'}),
    ).toBeNull();
    expect(save().getAttribute('aria-disabled')).toBe('true');
  });

  it('steps back through the changes that are not saved', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    const before = elementRows().length;
    await user.click(screen.getByRole('button', {name: '사각형'}));
    expect(elementRows()).toHaveLength(before + 1);
    expect(save().getAttribute('aria-disabled')).toBeNull();
    await user.keyboard('{Control>}z{/Control}');
    expect(elementRows()).toHaveLength(before);
    expect(save().getAttribute('aria-disabled')).toBe('true');
    await user.keyboard('{Control>}y{/Control}');
    expect(elementRows()).toHaveLength(before + 1);
  });

  it('adds a box with a name of its own, whose name field stops at the longest a theme file takes, and removes it again', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(screen.getByRole('button', {name: '글 상자'}));
    const added = elementRow(/글 상자|상자/u);
    expect(added).toBeTruthy();
    await openTab(user, '테마');
    const names = properties().getAllByRole('textbox', {name: '이름'});
    expect(names).toHaveLength(2);
    expect(names.map(field => field.getAttribute('maxlength'))).toEqual([
      String(THEME_FILE_LIMITS.name),
      String(THEME_FILE_LIMITS.name),
    ]);
    await user.click(elementRows()[0] ?? added);
    await user.keyboard('{Delete}');
    expect(elementRows().some(row => row.textContent.includes('상자'))).toBe(
      false,
    );
  });

  it('brings an element to the front and back with its menu', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    const names = () => elementRows().map(row => row.textContent);
    const before = names();
    const last = elementRows().at(-1);
    if (last === undefined) throw new Error('Missing element');
    fireEvent.contextMenu(last);
    await user.click(
      screen.getByRole('menuitem', {name: '맨 앞으로 가져오기'}),
    );
    expect(names()).toEqual([before.at(-1), ...before.slice(0, -1)]);
  });

  it('cuts selected elements together and undoes the removal', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    const before = elementRows().map(row => row.textContent);
    const first = elementRows()[0];
    if (first === undefined) throw new Error('Missing element');
    await user.click(first);
    await user.keyboard('{Control>}a{/Control}');
    await user.keyboard('{Control>}x{/Control}');
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: '제목'})).toBeNull(),
    );
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() =>
      expect(elementRows().map(row => row.textContent)).toEqual(before),
    );
    expect(
      elementRows().every(row => row.getAttribute('aria-selected') === 'true'),
    ).toBe(true);
  });

  it('pastes a cut element on another screen', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    const row = elementRow('사각형');
    fireEvent.contextMenu(row);
    await user.click(screen.getByRole('menuitem', {name: /^잘라내기/u}));
    await waitFor(() => expect(row.isConnected).toBe(false));
    await user.click(properties().getByRole('button', {name: 'Stage 편집'}));
    const first = elementRows()[0];
    if (first === undefined) throw new Error('Missing element');
    fireEvent.contextMenu(first);
    await user.click(screen.getByRole('menuitem', {name: /^붙여넣기/u}));
    await waitFor(() => expect(elementRow('사각형')).toBeTruthy());
  });

  it('keeps the elements when clipboard writing fails', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    const row = elementRow('제목');
    await user.click(row);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
      new Error('Write failed'),
    );
    fireEvent.contextMenu(row);
    await user.click(screen.getByRole('menuitem', {name: /^잘라내기/u}));
    await waitFor(() => expect(report).toHaveBeenCalled());
    expect(elementRow('제목')).toBe(row);
  });

  it('copies an element to another screen', async () => {
    const {user} = await setup();
    const data = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    await user.click(elementRow('사각형'));
    fireEvent.copy(elementRow('사각형'), {clipboardData});
    await user.click(properties().getByRole('button', {name: 'Stage 편집'}));
    const before = elementRows();
    const [first] = before;
    if (first === undefined) throw new Error('Missing element');
    fireEvent.paste(first, {clipboardData});
    await waitFor(() => expect(elementRows()).toHaveLength(before.length + 1));
    expect(elementRow('사각형')).toBeTruthy();
  });

  it('shows the fields of a shape and changes its fill', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.blank));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    await user.click(elementRow('사각형'));
    await user.click(properties().getByRole('radio', {name: '그라데이션'}));
    expect(properties().getAllByText(/^색 \d$/u).length).toBeGreaterThanOrEqual(
      2,
    );
    await user.click(properties().getByRole('checkbox', {name: '테두리'}));
    expect(properties().getByRole('spinbutton', {name: '두께'})).toBeTruthy();
  });
});

describe('a shape', () => {
  it('saves its corner, shadow and gradient colors as chosen', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.blank));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    await user.click(elementRow('사각형'));
    const corner = properties().getByRole('spinbutton', {name: '모서리'});
    fireEvent.change(corner, {target: {value: '24'}});
    fireEvent.blur(corner);
    await user.click(properties().getByRole('checkbox', {name: '그림자'}));
    await user.click(properties().getByRole('radio', {name: '그라데이션'}));
    await user.click(properties().getByRole('button', {name: '색 추가'}));
    await user.click(properties().getByRole('button', {name: '색 1 삭제'}));
    await overwrite(user);
    await waitFor(() => {
      const layout = saved(BUILT_IN_THEME_IDS.blank)?.screens.audience;
      const shape =
        layout?.mode === 'own'
          ? layout.elements.find(element => element.kind === 'shape')
          : undefined;
      expect(shape).toMatchObject({
        radius: 24,
        shadow: {blur: 16, color: '#000000', opacity: 35},
        fill: {angle: 0, stops: [{position: 100}, {position: 100}]},
      });
    });
  });

  it('turns a gradient back into one color, its first', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.blank));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    await user.click(elementRow('사각형'));
    await user.click(properties().getByRole('radio', {name: '그라데이션'}));
    expect(
      properties().getByRole('button', {name: '색 1 삭제'}),
    ).toHaveProperty('ariaDisabled', 'true');
    await user.click(properties().getByRole('radio', {name: '단색'}));
    expect(properties().queryByText(/^색 \d$/u)).toBeNull();
    expect(properties().getByRole('textbox', {name: '색'})).toHaveProperty(
      'value',
      '#FFFFFF',
    );
  });
});

describe('a theme and its screens', () => {
  const creedWarning = '저장하면 회중 화면에 ‘본문’이 나오지 않습니다.';

  async function emptyScreen(user: User) {
    await openTab(user, '화면');
    await user.click(properties().getByRole('radio', {name: '비움'}));
  }

  it('focuses Cancel and keeps the unsaved changes when Enter or Escape cancels the warning', async () => {
    const {user, saved} = await setup();
    const id = BUILT_IN_THEME_IDS.creed;
    await user.click(themeRow(id));
    await emptyScreen(user);

    for (const key of ['{Enter}', '{Escape}']) {
      await user.click(save());
      const dialog = within(
        screen.getByRole('alertdialog', {name: creedWarning}),
      );
      expect(document.activeElement).toBe(
        dialog.getByRole('button', {name: '취소'}),
      );
      await user.keyboard(key);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(saved(id)?.screens.audience.mode).toBe('own');
      expect(
        properties()
          .getByRole('radio', {name: '비움'})
          .getAttribute('aria-checked'),
      ).toBe('true');
    }
  });

  it('asks the unchanged overwrite question after the warning is accepted', async () => {
    const {user, saved} = await setup();
    const id = BUILT_IN_THEME_IDS.creed;
    await user.click(themeRow(id));
    await emptyScreen(user);
    await user.click(save());
    await user.click(
      within(screen.getByRole('alertdialog', {name: creedWarning})).getByRole(
        'button',
        {name: '그래도 저장'},
      ),
    );

    const overwriteDialog = screen.getByRole('alertdialog', {
      name: '‘사도신경, 주기도문’ 테마를 덮어쓰시겠습니까?',
    });
    expect(saved(id)?.screens.audience.mode).toBe('own');
    const confirm = within(overwriteDialog).getByRole('button', {
      name: '덮어쓰기',
    });
    expect(document.activeElement).toBe(confirm);
    await user.click(confirm);
    await waitFor(() => expect(saved(id)?.screens.audience.mode).toBe('empty'));
  });

  it('opens the overwrite question immediately when the changed phrase retains the box', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.creed));
    await user.click(elementRow('본문'));
    const phrase = properties().getByRole('textbox', {name: '문구 1'});
    fireEvent.change(phrase, {target: {value: '{본문} 아멘'}});
    fireEvent.blur(phrase);
    await user.click(save());
    const dialog = within(
      screen.getByRole('alertdialog', {
        name: '‘사도신경, 주기도문’ 테마를 덮어쓰시겠습니까?',
      }),
    );
    expect(dialog.queryByRole('button', {name: '그래도 저장'})).toBeNull();
  });

  it('warns when accepting the leave question and leaves only after saving', async () => {
    const {user, saved, leaveGuard} = await setup();
    const id = BUILT_IN_THEME_IDS.creed;
    await user.click(themeRow(id));
    await emptyScreen(user);
    const proceed = vi.fn();

    async function requestLeave() {
      act(() => leaveGuard.leave(proceed));
      const leave = within(
        screen.getByRole('alertdialog', {
          name: '‘사도신경, 주기도문’ 테마의 변경을 저장하시겠습니까?',
        }),
      );
      await user.click(leave.getByRole('button', {name: '저장'}));
      return within(screen.getByRole('alertdialog', {name: creedWarning}));
    }

    const canceled = await requestLeave();
    await user.click(canceled.getByRole('button', {name: '취소'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(proceed).not.toHaveBeenCalled();
    expect(saved(id)?.screens.audience.mode).toBe('own');

    const accepted = await requestLeave();
    await user.click(accepted.getByRole('button', {name: '그래도 저장'}));
    await waitFor(() => expect(proceed).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(saved(id)?.screens.audience.mode).toBe('empty');
  });

  it('names both affected screens and describes the loss once per screen', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.creed));
    await emptyScreen(user);
    await user.click(properties().getByRole('button', {name: 'Capture 편집'}));
    await emptyScreen(user);
    await user.click(save());
    const dialog = within(
      screen.getByRole('alertdialog', {
        name: '저장하면 회중, 방송 화면에 ‘본문’이 나오지 않습니다.',
      }),
    );
    for (const name of ['회중', '방송']) {
      expect(
        dialog.getByText(
          `‘사도신경, 주기도문’ 테마의 ${name} 화면 문구에 {본문}이 없습니다.`,
        ),
      ).toBeTruthy();
    }
  });

  it('names two lost boxes on one screen and inflects for the last box', async () => {
    const {user} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    await emptyScreen(user);
    await user.click(save());
    const dialog = within(
      screen.getByRole('alertdialog', {
        name: '저장하면 회중 화면에 ‘제목’, ‘내용’이 나오지 않습니다.',
      }),
    );
    expect(
      dialog.getByText(
        '‘광고’ 테마의 회중 화면 문구에 {제목}, {내용}이 없습니다.',
      ),
    ).toBeTruthy();
  });

  it('warns that the stage will lose its lyrics before saving an empty layout', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(properties().getByRole('button', {name: 'Stage 편집'}));
    await emptyScreen(user);
    await user.click(save());
    const warning = screen.getByRole('alertdialog', {
      name: '저장하면 무대 화면에 ‘가사’가 나오지 않습니다.',
    });
    await user.click(
      within(warning).getByRole('button', {name: '그래도 저장'}),
    );
    await user.click(screen.getByRole('button', {name: '덮어쓰기'}));
    await waitFor(() =>
      expect(saved(BUILT_IN_THEME_IDS.lyrics)?.screens.stage.mode).toBe(
        'empty',
      ),
    );
  });

  it('changes the next text of a theme', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await openTab(user, '테마');
    await user.click(properties().getByRole('button', {name: '문구 3 삭제'}));
    await overwrite(user);
    await waitFor(() =>
      expect(saved(BUILT_IN_THEME_IDS.lyrics)?.next.content).toHaveLength(2),
    );
  });

  it('puts a value in brackets into the first text of a box', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await openTab(user, '테마');
    const [insert] = properties().getAllByRole('button', {name: '값 넣기'});
    if (insert === undefined) throw new Error('no 값 넣기');
    await user.click(insert);
    await user.click(screen.getByRole('menuitem', {name: '(구절)'}));
    await overwrite(user);
    await waitFor(() =>
      expect(saved(BUILT_IN_THEME_IDS.lyrics)?.boxes[0]?.default).toBe(
        '{(구절)}',
      ),
    );
  });

  it('asks before another theme is opened, and can drop the changes', async () => {
    const {user, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    await user.click(themeRow(BUILT_IN_THEME_IDS.notice));
    await user.click(screen.getByRole('button', {name: '저장 안 함'}));
    expect(
      themeRow(BUILT_IN_THEME_IDS.notice).getAttribute('aria-selected'),
    ).toBe('true');
    expect(saved(BUILT_IN_THEME_IDS.lyrics)?.screens).toEqual(
      themes().themes.find(theme => theme.id === BUILT_IN_THEME_IDS.lyrics)
        ?.screens,
    );
  });

  it('asks before the workspace is left', async () => {
    const {user, leaveGuard} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    const proceed = vi.fn();
    act(() => leaveGuard.leave(proceed));
    expect(proceed).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', {name: '사각형'}));
    act(() => leaveGuard.leave(proceed));
    expect(proceed).toHaveBeenCalledOnce();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: '저장',
      }),
    );
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(2));
  });
});

describe('the list', () => {
  async function menu(user: User, row: HTMLElement, entry: string) {
    fireEvent.contextMenu(row);
    await user.click(
      screen.getByRole(
        entry.endsWith('지정') ? 'menuitemcheckbox' : 'menuitem',
        {
          name: entry,
        },
      ),
    );
  }

  function expectOpen(id: ThemeFile['id']) {
    const row = themeRow(id);
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(row);
    expect(useThemeRequest.getState().current?.themeId).toBe(id);
  }

  it.each(['copy', 'new', 'failure'])(
    'opens the added row before the write settles: %s',
    async action => {
      const {user, api} = await setup();
      const original = BUILT_IN_THEME_IDS.lyrics;
      await user.click(themeRow(original));
      const pending = Promise.withResolvers<undefined>();
      const saveEdit = api.settings.edit;
      const mockEdit = vi
        .spyOn(api.settings, 'edit')
        .mockImplementationOnce(async edit => {
          await pending.promise;
          if (action === 'failure') throw new Error('Write failed');
          return saveEdit(edit);
        });
      if (action === 'new') {
        await user.click(screen.getByRole('button', {name: '새 테마'}));
        await user.click(screen.getByRole('menuitem', {name: '광고'}));
      } else {
        await user.keyboard('{Control>}d{/Control}');
      }
      await waitFor(() =>
        expect(useThemeRequest.getState().current?.themeId).not.toBe(original),
      );
      const added = useThemeRequest.getState().current?.themeId;
      if (!added || added === original) throw new Error('Missing added theme');
      expectOpen(added);
      await act(async () => pending.resolve(undefined));
      mockEdit.mockRestore();
      if (action === 'failure') {
        expectOpen(original);
        expect(
          screen
            .getByRole('listbox', {name: '테마'})
            .querySelector(`[data-value="${added}"]`),
        ).toBeNull();
        expect(report).toHaveBeenCalledWith(
          expect.objectContaining({title: '테마를 저장하지 못했습니다.'}),
        );
        return;
      }
      await user.keyboard('{Control>}z{/Control}');
      await waitFor(() => expectOpen(original));
      await user.keyboard('{Control>}y{/Control}');
      await waitFor(() => expectOpen(added));
    },
  );

  it('asks before copying a changed theme and leaves the draft alone on cancel', async () => {
    const {user, api} = await setup();
    const id = BUILT_IN_THEME_IDS.lyrics;
    await user.click(themeRow(id));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    const mockEdit = vi.spyOn(api.settings, 'edit');
    await menu(user, themeRow(id), '복제');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(mockEdit).not.toHaveBeenCalled();
    expect(save().getAttribute('aria-disabled')).toBeNull();
    expect(useThemeRequest.getState().current?.themeId).toBe(id);
    mockEdit.mockRestore();
  });

  it.each(['move', 'rename'])(
    'opens the affected theme on undo and redo of a %s',
    async action => {
      const {user, list} = await setup();
      const id = BUILT_IN_THEME_IDS.lyrics;
      const other = BUILT_IN_THEME_IDS.songTitle;
      await user.click(themeRow(id));
      if (action === 'move') {
        const dataTransfer = {
          effectAllowed: '',
          dropEffect: '',
          setData: vi.fn(),
        };
        fireEvent.dragStart(themeRow(id), {dataTransfer});
        fireEvent.drop(themeRow(other), {dataTransfer});
        await waitFor(() => expect(list().themes[0]?.id).toBe(id));
      } else {
        fireEvent.keyDown(themeRow(id), {key: 'Enter'});
        const field = within(themeRow(id)).getByRole('textbox');
        fireEvent.change(field, {target: {value: 'Renamed'}});
        fireEvent.keyDown(field, {key: 'Enter'});
        await waitFor(() =>
          expect(list().themes.some(row => row.name === 'Renamed')).toBe(true),
        );
      }
      for (const key of ['z', 'y']) {
        await user.click(themeRow(other));
        await user.keyboard(`{Control>}${key}{/Control}`);
        await waitFor(() => expectOpen(id));
      }
    },
  );

  it('makes a theme for a purpose, and the one new slides get', async () => {
    const {user, list} = await setup();
    await user.click(screen.getByRole('button', {name: '새 테마'}));
    await user.click(screen.getByRole('menuitem', {name: '광고'}));
    await waitFor(() =>
      expect(list().themes).toHaveLength(themes().themes.length + 1),
    );
    const added = list().themes.find(
      theme => !themes().themes.some(known => known.id === theme.id),
    );
    expect(added?.purpose).toBe('notice');
    if (added === undefined) throw new Error('Missing theme');
    await menu(user, themeRow(added.id), '기본으로 지정');
    await waitFor(() => expect(list().defaults.notice).toBe(added.id));
  });

  it('duplicates and deletes a theme of the operator, and not one of the app', async () => {
    const {user, list} = await setup();
    await menu(user, themeRow(BUILT_IN_THEME_IDS.lyrics), '복제');
    await waitFor(() =>
      expect(list().themes).toHaveLength(themes().themes.length + 1),
    );
    const copy = list().themes.find(
      theme => !themes().themes.some(known => known.id === theme.id),
    );
    if (copy === undefined) throw new Error('Missing copy');
    fireEvent.contextMenu(themeRow(BUILT_IN_THEME_IDS.notice));
    expect(
      screen
        .getByRole('menuitem', {name: '삭제'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await user.keyboard('{Escape}');
    await menu(user, themeRow(copy.id), '삭제');
    const confirm = screen.queryByRole('alertdialog');
    if (confirm !== null) {
      await user.click(within(confirm).getByRole('button', {name: '삭제'}));
    }
    await waitFor(() =>
      expect(list().themes).toHaveLength(themes().themes.length),
    );
  });

  it('undoes a pending theme deletion once and focuses the restored row after each undo', async () => {
    const {user, api, saved} = await setup();
    const original = BUILT_IN_THEME_IDS.lyrics;
    await user.click(themeRow(original));
    await user.keyboard('{Control>}d{/Control}');
    await waitFor(() =>
      expect(useThemeRequest.getState().current?.themeId).not.toBe(original),
    );
    const copy = useThemeRequest.getState().current?.themeId;
    if (!copy) throw new Error('Missing copy');
    const save = Promise.withResolvers<undefined>();
    const write = api.settings.edit;
    const mockEdit = vi
      .spyOn(api.settings, 'edit')
      .mockImplementationOnce(async edit => {
        await save.promise;
        return write(edit);
      });
    await user.keyboard('{Delete}');
    await waitFor(() => expect(mockEdit).toHaveBeenCalledOnce());
    await user.keyboard('{Control>}z{/Control}');
    await act(async () => save.resolve(undefined));
    await waitFor(() => expectOpen(copy));
    expect(mockEdit).toHaveBeenCalledTimes(2);
    await user.keyboard('{Control>}y{/Control}');
    await waitFor(() => expect(saved(copy)).toBeUndefined());
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expectOpen(copy));
    expect(mockEdit).toHaveBeenCalledTimes(4);
    mockEdit.mockRestore();
  });

  it.each([false, true])(
    'focuses the neighbor, restored row and neighbor again after deletion at the end: %s',
    async last => {
      const {user, list} = await setup();
      // NOTE(0913vision): jsdom has no layout. Measure the windowed list before
      // selecting the last row so the newly inserted row can scroll into view.
      const viewport = screen.getByRole('listbox', {
        name: '테마',
      }).parentElement;
      if (!viewport) throw new Error('Missing theme viewport');
      viewport.style.setProperty('--size-row', '28px');
      Object.defineProperty(viewport, 'clientHeight', {value: 84});
      fireEvent.scroll(viewport);
      await user.click(themeRow(BUILT_IN_THEME_IDS.songTitle));
      if (last) await user.keyboard('{End}');
      const source = last ? list().themes.at(-1) : list().themes[0];
      if (!source) throw new Error('Missing theme');
      await menu(user, themeRow(source.id), '복제');
      await waitFor(() =>
        expect(list().themes).toHaveLength(themes().themes.length + 1),
      );
      const index =
        list().themes.findIndex(theme => theme.id === source.id) + 1;
      const copy = list().themes[index];
      const neighbor = list().themes[index + 1] ?? source;
      if (!copy) throw new Error('Missing copy');
      const focused = async (id: ThemeFile['id']) => {
        await waitFor(() => expect(document.activeElement).toBe(themeRow(id)));
        expectOpen(id);
      };
      await focused(copy.id);
      await user.keyboard('{Delete}');
      await focused(neighbor.id);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      const notice = report.mock.calls.at(-1)?.[0];
      expect(notice?.title).toBe(`${copy.name} 삭제함`);
      const close = vi.fn();
      const stop = notice?.subscribeUntilResolved?.(close);
      expect(close).not.toHaveBeenCalled();
      await user.keyboard('{Control>}z{/Control}');
      await focused(copy.id);
      expect(close).toHaveBeenCalledOnce();
      stop?.();
      await user.keyboard('{Control>}y{/Control}');
      await focused(neighbor.id);
      const undo = report.mock.calls
        .at(-1)?.[0]
        .actions?.find(action => action.label === '되돌리기');
      expect(undo).toBeDefined();
      act(() => undo?.onSelect());
      await focused(copy.id);
    },
  );

  it('counts slides across services, templates and songs and defaults to cancelling a used theme deletion', async () => {
    const {api, user, list} = await setup();
    await menu(user, themeRow(BUILT_IN_THEME_IDS.lyrics), '복제');
    await waitFor(() =>
      expect(list().themes).toHaveLength(themes().themes.length + 1),
    );
    const copy = list().themes.find(
      theme => !themes().themes.some(known => known.id === theme.id),
    );
    if (!copy) throw new Error('Missing copy');
    const slide = (number: number) =>
      slideOf(number, 'lyrics', {theme: copy.id});
    const service = pastDocument.service;
    const template = templateDocument.template;
    const item = service.order.find(hasSlides);
    if (!item) throw new Error('Missing item');
    const song = sampleSong([slide(4), slideOf(5, 'lyrics')]);
    vi.spyOn(api.services, 'list').mockResolvedValue(serviceEntries);
    vi.spyOn(api.services, 'get').mockResolvedValue({
      ...pastDocument,
      service: {...service, order: [{...item, slides: [slide(1), slide(2)]}]},
    });
    vi.spyOn(api.templates, 'list').mockResolvedValue(templateEntries);
    vi.spyOn(api.templates, 'get').mockResolvedValue({
      ...templateDocument,
      template: {...template, order: [{...item, slides: [slide(3)]}]},
    });
    vi.spyOn(api.songs, 'list').mockResolvedValue([
      {
        id: song.id,
        title: song.title,
        access: 'editable',
        usedBy: [],
        slideCount: 2,
      },
    ]);
    vi.spyOn(api.songs, 'get').mockResolvedValue({
      song,
      access: 'editable',
      revision: 1,
    });
    await user.click(themeRow(copy.id));
    await user.keyboard('{Delete}');
    const dialog = await screen.findByRole('alertdialog', {
      name: '테마를 삭제하시겠습니까?',
    });
    expect(
      within(dialog).getByText(
        '이 테마를 쓰는 슬라이드가 4장 있습니다. 삭제하면 그 슬라이드는 기본 테마로 보입니다.',
      ),
    ).toBeDefined();
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', {name: '취소'}),
    );
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(themeRow(copy.id));
    expect(report).not.toHaveBeenCalled();
    await user.keyboard('{Delete}');
    await user.click(await screen.findByRole('button', {name: '삭제'}));
    await waitFor(() =>
      expect(list().themes).toHaveLength(themes().themes.length),
    );
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({title: `${copy.name} 삭제함`}),
    );
  });

  it('renames the focused theme in place and returns focus after Escape and Enter', async () => {
    const {list} = await setup();
    const row = themeRow(BUILT_IN_THEME_IDS.lyrics);
    fireEvent.keyDown(row, {key: 'Enter'});
    const field = within(row).getByRole('textbox');
    fireEvent.change(field, {target: {value: '새 테마'}});
    fireEvent.keyDown(field, {key: 'Enter', isComposing: true});
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, {key: 'Escape'});
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, {key: 'Enter'});
    const next = within(row).getByRole('textbox');
    fireEvent.change(next, {target: {value: '새 테마'}});
    fireEvent.keyDown(next, {key: 'Enter'});
    await waitFor(() =>
      expect(list().themes.some(theme => theme.name === '새 테마')).toBe(true),
    );
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('saves a changed theme under another name', async () => {
    const {user, list, saved} = await setup();
    await user.click(themeRow(BUILT_IN_THEME_IDS.lyrics));
    await user.click(screen.getByRole('button', {name: '사각형'}));
    const saveAs = screen.getByRole('button', {name: '다른 이름으로 저장…'});
    await user.click(saveAs);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(saveAs);
    await user.click(saveAs);
    const name = screen.getByRole('textbox', {name: '테마 이름'});
    fireEvent.change(name, {target: {value: '내 가사'}});
    fireEvent.keyDown(name, {key: 'Enter'});
    await waitFor(() =>
      expect(list().themes.some(theme => theme.name === '내 가사')).toBe(true),
    );
    expect(saved(BUILT_IN_THEME_IDS.lyrics)?.screens).toEqual(
      themes().themes.find(theme => theme.id === BUILT_IN_THEME_IDS.lyrics)
        ?.screens,
    );
    const own = list().themes.find(theme => theme.name === '내 가사');
    if (own === undefined) throw new Error('Missing theme');
    expect(themeRow(own.id).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(themeRow(own.id)));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(
      within(themeRow(own.id)).getByRole('textbox'),
    );
  });
});
