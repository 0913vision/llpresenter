import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useEffect, useState, type JSX} from 'react';
import {workspaceShortcuts} from '@renderer/app/shell/menubar/workspaceShortcuts';
import {ToolbarTabs} from '@renderer/ui/buttons/ToolbarTabs';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {afterEach, expect, it} from 'vitest';
import {KeptFrame} from '@renderer/app/shell/workspace/KeptFrame';
import {useShow} from '@renderer/session/show/showStore';
import {applyService} from '@renderer/session/show/show';
import {sampleService} from '@fixtures/renderer/session/sampleService';

afterEach(() => {
  cleanup();
  applyService(null);
});

it.each(['button', 'textbox', 'dialog'] as const)(
  'handles focus on a %s when a service opens in show',
  control => {
    render(
      <KeptFrame workspace="show" visible>
        <div role="listbox" aria-label="슬라이드" tabIndex={0} />
        <button type="button" />
        <input />
        <div role="dialog" tabIndex={0} />
      </KeptFrame>,
    );
    const focused = screen.getByRole(control);
    focused.focus();
    act(() => applyService(sampleService));
    expect(document.activeElement).toBe(
      control === 'button' ? screen.getByRole('listbox') : focused,
    );
  },
);

it.each(['show', 'prep'] as const)(
  'focuses 새 예배… on entering $workspace without a service and after closing one',
  workspace => {
    function Order({visible}: {readonly visible: boolean}): JSX.Element {
      const serviceId = useShow(view => view.serviceId);
      return (
        <KeptFrame workspace={workspace} visible={visible}>
          <button type="button" aria-label="항목 추가" />
          <div role="listbox" aria-label="슬라이드" tabIndex={0} />
          {serviceId === null && (
            <button type="button" data-new-service>
              새 예배…
            </button>
          )}
        </KeptFrame>
      );
    }
    const view = render(<Order visible />);
    const newService = (): HTMLElement =>
      screen.getByRole('button', {name: '새 예배…'});
    expect(document.activeElement).toBe(newService());
    screen.getByRole('listbox').focus();
    view.rerender(<Order visible={false} />);
    view.rerender(<Order visible />);
    expect(document.activeElement).toBe(newService());

    act(() => useShow.setState({serviceId: 'open'}));
    screen.getByRole('button', {name: '항목 추가'}).focus();
    act(() => useShow.setState({serviceId: null}));
    expect(document.activeElement).toBe(newService());
  },
);

const entries = [
  {workspace: 'prep', label: '예배 순서', add: '항목 추가', code: 'Digit2'},
  {
    workspace: 'library',
    label: '라이브러리 악보',
    add: '악보 가져오기…',
    code: 'Digit3',
  },
  {workspace: 'screens', label: '테마', add: '새 테마', code: 'Digit4'},
  {workspace: 'show', label: '슬라이드', add: '항목 추가', code: 'Digit1'},
] as const;

function Entry({
  entry,
  rows,
  chosen,
}: {
  readonly entry: (typeof entries)[number];
  readonly rows: number;
  readonly chosen?: number;
}): JSX.Element {
  const [active, setActive] = useState<Workspace | null>(null);
  useWindowShortcuts(
    workspaceShortcuts({
      onWorkspace: setActive,
      onTab: setActive,
      onMedia: () => undefined,
      imported: false,
    }),
  );
  const grid = entry.workspace === 'show';
  return (
    <>
      <ToolbarTabs
        tabs={[
          {value: 'other', icon: 'slides', label: 'Other'},
          {value: entry.workspace, icon: 'slides', label: 'Enter'},
        ]}
        value={active ?? 'other'}
        label="Workspace"
        onChange={value => setActive(value === 'other' ? null : value)}
        keepPointerFocus
      />
      <button type="button" onClick={() => setActive(null)}>
        Leave
      </button>
      <KeptFrame workspace={entry.workspace} visible={active !== null}>
        <input
          aria-label="Field"
          defaultValue="abc"
          onFocus={event => event.currentTarget.select()}
        />
        <button
          type="button"
          aria-label={entry.add}
          data-library-add={entry.workspace === 'library' || undefined}
        />
        {rows > 0 && (
          <div
            role="listbox"
            aria-label={entry.label}
            tabIndex={grid ? 0 : undefined}
          >
            {Array.from({length: rows}, (_, index) => (
              <div
                key={index}
                role="option"
                tabIndex={-1}
                aria-selected={index === chosen}
              >
                {index}
              </div>
            ))}
          </div>
        )}
      </KeptFrame>
    </>
  );
}

it.each(entries)(
  'enters $workspace by tab and shortcut and restores the caret',
  entry => {
    render(<Entry entry={entry} rows={2} chosen={1} />);
    const tab = screen.getByRole('tab', {name: 'Enter'});
    tab.focus();
    fireEvent.click(tab);
    expect(document.activeElement).toBe(
      entry.workspace === 'show'
        ? screen.getByRole('listbox')
        : screen.getByRole('option', {name: '1'}),
    );
    const field = screen.getByRole<HTMLInputElement>('textbox');
    field.focus();
    field.setSelectionRange(1, 1);
    fireEvent.click(screen.getByRole('button', {name: 'Leave'}));
    fireEvent.keyDown(window, {code: entry.code, ctrlKey: true});
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([1, 1]);
  },
);

it.each(entries)(
  'returns to the previous $workspace row on a tab click',
  async entry => {
    const user = userEvent.setup();
    render(<Entry entry={entry} rows={2} />);
    fireEvent.keyDown(window, {code: entry.code, ctrlKey: true});
    const previous =
      entry.workspace === 'show'
        ? screen.getByRole('listbox')
        : screen.getByRole('option', {name: '1'});
    previous.focus();
    await user.click(screen.getByRole('tab', {name: 'Other'}));
    const tab = screen.getByRole('tab', {name: 'Enter'});
    await user.click(tab);
    expect(document.activeElement).toBe(previous);
    expect(tab.tabIndex).toBe(0);
  },
);

it.each(entries)(
  'enters $workspace on the first row or the add control',
  entry => {
    const view = render(<Entry entry={entry} rows={2} />);
    fireEvent.keyDown(window, {code: entry.code, ctrlKey: true});
    expect(document.activeElement).toBe(
      entry.workspace === 'show'
        ? screen.getByRole('listbox')
        : screen.getByRole('option', {name: '0'}),
    );
    fireEvent.click(screen.getByRole('button', {name: 'Leave'}));
    view.rerender(<Entry entry={entry} rows={0} />);
    fireEvent.click(screen.getByRole('tab', {name: 'Enter'}));
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: entry.add}),
    );
  },
);

function Frames({shown}: {readonly shown: 'prep' | 'show'}): JSX.Element {
  return (
    <>
      <input aria-label="검색" />
      <KeptFrame workspace="show" visible={shown === 'show'}>
        <button type="button">진행 단추</button>
      </KeptFrame>
      <KeptFrame workspace="prep" visible={shown === 'prep'}>
        <button type="button">첫째 항목</button>
        <button type="button">둘째 항목</button>
      </KeptFrame>
    </>
  );
}

it('focuses the chosen row after a new service dialog restores its opener', async () => {
  function Dialog(): null {
    useEffect(
      () => () => {
        screen.getByText('Title').focus();
      },
      [],
    );
    return null;
  }
  const frame = (opened: boolean) => (
    <>
      <KeptFrame workspace="prep" visible orderFocus={opened ? 1 : 0}>
        <button>Title</button>
        <div role="listbox" aria-label="예배 순서">
          <button role="option" aria-selected={false}>
            Other
          </button>
          <button role="option" aria-selected>
            Chosen
          </button>
        </div>
      </KeptFrame>
      {!opened && <Dialog />}
    </>
  );
  const view = render(frame(false));
  screen.getByText('Title').focus();
  await act(async () => view.rerender(frame(true)));
  expect(document.activeElement).toBe(screen.getByText('Chosen'));
});

it('returns to the first order row after the opening dialog releases the frame', async () => {
  const frame = (orderFocus: number, inert: boolean): JSX.Element => (
    <div inert={inert}>
      <KeptFrame workspace="prep" visible orderFocus={orderFocus}>
        <input aria-label="Search" />
        <div role="listbox" aria-label="예배 순서">
          <div role="option" aria-selected tabIndex={0}>
            First
          </div>
        </div>
      </KeptFrame>
    </div>
  );
  const view = render(frame(0, false));
  screen.getByRole('textbox').focus();
  view.rerender(frame(1, true));
  await act(async () => view.rerender(frame(1, false)));
  expect(document.activeElement).toBe(screen.getByRole('option'));
});

it('gives the focus back to where it was in a frame when the frame shows again', () => {
  const view = render(<Frames shown="prep" />);
  screen.getByRole('button', {name: '둘째 항목'}).focus();
  view.rerender(<Frames shown="show" />);
  // NOTE(0913vision): Chromium takes the focus out of a frame that turns
  // inert, to the page; jsdom keeps it, so the test does it.
  act(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  expect(document.activeElement).toBe(document.body);
  view.rerender(<Frames shown="prep" />);
  expect(document.activeElement).toBe(
    screen.getByRole('button', {name: '둘째 항목'}),
  );
});

it('restores the frame even when an outside control took focus', () => {
  const view = render(<Frames shown="prep" />);
  const row = screen.getByRole('button', {name: '둘째 항목'});
  row.focus();
  view.rerender(<Frames shown="show" />);
  const search = screen.getByRole('textbox', {name: '검색'});
  search.focus();
  view.rerender(<Frames shown="prep" />);
  expect(document.activeElement).toBe(row);
});

it('does not take focus when the frame has no entry target', () => {
  const view = render(<Frames shown="prep" />);
  view.rerender(<Frames shown="show" />);
  expect(document.activeElement).toBe(document.body);
});

function ListFrames({
  shown,
  chosen,
}: {
  readonly shown: 'prep' | 'library';
  readonly chosen: string;
}): JSX.Element {
  return (
    <>
      <KeptFrame workspace="prep" visible={shown === 'prep'}>
        <button type="button">라이브러리에서 보기</button>
      </KeptFrame>
      <KeptFrame workspace="library" visible={shown === 'library'}>
        <div role="listbox" aria-label="라이브러리 곡">
          {['첫째 곡', '둘째 곡'].map(name => (
            <div
              key={name}
              role="option"
              tabIndex={-1}
              aria-selected={name === chosen}
            >
              {name}
            </div>
          ))}
        </div>
      </KeptFrame>
    </>
  );
}

it('gives the focus back to the row chosen meanwhile, not the old row of the list', () => {
  const view = render(<ListFrames shown="library" chosen="첫째 곡" />);
  screen.getByRole('option', {name: '첫째 곡'}).focus();
  view.rerender(<ListFrames shown="prep" chosen="첫째 곡" />);
  act(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  view.rerender(<ListFrames shown="prep" chosen="둘째 곡" />);
  view.rerender(<ListFrames shown="library" chosen="둘째 곡" />);
  expect(document.activeElement).toBe(
    screen.getByRole('option', {name: '둘째 곡'}),
  );
});
