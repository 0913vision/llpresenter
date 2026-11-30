import {StrictMode} from 'react';
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {editorFixture} from '@fixtures/renderer/features/songs/editorFixture';
import {seedSampleService} from '@fixtures/renderer/session/sampleService';
import {createMemoryColumnWidthStore} from '@renderer/app/shell/columns/columnWidthStore';
import {useLive} from '@renderer/session/live';
import {applyService} from '@renderer/session/show/show';
import {App} from '@renderer/app/App';
import {useClearKeys} from '@renderer/features/presentation/keyboard/clearKeys';
import * as clearState from '@renderer/session/show/clear';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {TextField} from '@renderer/ui/fields/TextField';
import {ControlSession} from '@renderer/app/controlSession';

vi.mock('@renderer/rendering/outputRenderer', () => ({
  OutputRenderer: class {
    ready = () => true;
    revealIncomplete = () => undefined;
    render = vi.fn();
    dispose = vi.fn();
  },
}));

const sessions: ControlSession[] = [];

function mountApp() {
  const fixture = editorFixture();
  const send = vi.spyOn(fixture.api.live, 'send');
  const openPreferences = vi.spyOn(fixture.api.window, 'openPreferences');
  window.llp = fixture.api;
  const session = new ControlSession(fixture.api);
  sessions.push(session);
  render(
    <StrictMode>
      <App
        columnWidthStore={createMemoryColumnWidthStore()}
        session={session}
      />
    </StrictMode>,
  );
  return {send, openPreferences};
}

beforeEach(() => {
  seedSampleService();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(async () => {
  cleanup();
  for (const session of sessions.splice(0)) session.dispose();
  applyService(null);
  useLive.setState({state: null});
  delete window.llp;
  vi.restoreAllMocks();
});

// NOTE(0913vision): Spec 08, "What must never happen during a service": a
// workspace switch and the 환경설정 window never change the output, and F1 to
// F6 work with a dialog open and a text field focused.
it('sends no output command for any workspace switch', () => {
  const {send} = mountApp();

  for (const name of ['준비', '테마', '진행', '준비', '진행']) {
    fireEvent.click(screen.getByRole('tab', {name}));
  }

  expect(send).not.toHaveBeenCalled();
});

it('switches to each toolbar tab with Ctrl 1 through Ctrl 4 from any tab', async () => {
  const {send} = mountApp();
  const toolbar = within(screen.getByRole('tablist', {name: '화면 전환'}));
  const tabs = ['진행', '준비', '라이브러리', '테마'];
  expect(toolbar.getAllByRole('tab').map(tab => tab.textContent)).toEqual(tabs);
  for (const start of tabs) {
    for (const [index, target] of tabs.entries()) {
      fireEvent.click(toolbar.getByRole('tab', {name: start}));
      await waitFor(() =>
        expect(toolbar.getByRole('tab', {selected: true}).textContent).toBe(
          start,
        ),
      );
      const digit = String(index + 1);
      fireEvent.keyDown(document.body, {
        key: digit,
        code: `Digit${digit}`,
        ctrlKey: true,
      });
      await waitFor(() =>
        expect(toolbar.getByRole('tab', {selected: true}).textContent).toBe(
          target,
        ),
      );
    }
  }
  expect(send).not.toHaveBeenCalled();
});

it('leaves a focused text field in control of number keys', () => {
  mountApp();
  const toolbar = within(screen.getByRole('tablist', {name: '화면 전환'}));
  fireEvent.click(toolbar.getByRole('tab', {name: '준비'}));
  render(<TextField aria-label="이름" value="" onChange={vi.fn()} />);
  const field = screen.getByRole('textbox', {name: '이름'});
  field.focus();
  expect(
    fireEvent.keyDown(field, {key: '1', code: 'Digit1', ctrlKey: true}),
  ).toBe(true);
  expect(fireEvent.keyDown(field, {key: '1', code: 'Digit1'})).toBe(true);
  expect(toolbar.getByRole('tab', {selected: true}).textContent).toBe('준비');
});

it('opens 환경설정 from the LoveLight menu without an output command', async () => {
  const {send, openPreferences} = mountApp();

  await userEvent.click(screen.getByRole('menuitem', {name: 'LoveLight'}));
  await userEvent.click(screen.getByRole('menuitem', {name: /환경설정/}));

  expect(openPreferences).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
});

it.each(['F1', 'F4', 'F6'])(
  '%s still clears with a dialog open and its text field focused',
  key => {
    const clear = vi
      .spyOn(clearState, 'clearLayer')
      .mockImplementation(() => {});
    const {unmount} = renderHook(() => useClearKeys());
    render(
      <Dialog
        title="이름 바꾸기"
        size="m"
        onCancel={() => {}}
        primary={{label: '확인', onSelect: () => {}}}
      >
        <TextField aria-label="이름" value="" onChange={() => {}} />
      </Dialog>,
    );
    const field = screen.getByRole('textbox', {name: '이름'});
    field.focus();

    field.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: key,
        key: 'Unidentified',
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(clear).toHaveBeenCalledOnce();
    unmount();
  },
);
