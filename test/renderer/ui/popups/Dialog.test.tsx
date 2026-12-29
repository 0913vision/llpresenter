import {act, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {describe, expect, it, vi} from 'vitest';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {Checkbox} from '@renderer/ui/choices/Checkbox';
import {Dialog, DialogBox, DialogField} from '@renderer/ui/popups/Dialog';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {enterPressesPrimary} from '@renderer/ui/popups/useModal';
import {layerContainer} from '@renderer/ui/popups/layers';
import {installMockClock} from '@fixtures/mockClock';
import {
  hoverForTooltip,
  letTimePass,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {TOOLTIP_DELAY_MS} from '@renderer/ui/popups/tooltipController';

interface Handlers {
  readonly onCancel?: () => void;
  readonly onCreate?: () => void;
  readonly createDisabled?: boolean;
}

function NewService({
  onCancel = () => {},
  onCreate = () => {},
  createDisabled = false,
}: Handlers): JSX.Element {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('주일 예배');
  const [notes, setNotes] = useState('');
  const close = (run: () => void) => () => {
    run();
    setOpen(false);
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        새 예배
      </button>
      {open ? (
        <Dialog
          title="새 예배"
          size="l"
          onCancel={close(onCancel)}
          primary={{
            label: '만들기',
            onSelect: close(onCreate),
            disabled: createDisabled,
          }}
          bottomBar={
            <DialogField label="이름">
              <TextField aria-label="이름" value={name} onChange={setName} />
            </DialogField>
          }
        >
          <TextArea aria-label="메모" value={notes} onChange={setNotes} />
        </Dialog>
      ) : null}
    </>
  );
}

async function openDialog(): Promise<void> {
  await userEvent.click(screen.getByRole('button', {name: '새 예배'}));
}

it('closes on an outside click when explicitly enabled', async () => {
  const cancel = vi.fn();
  render(
    <Dialog
      title="Edit"
      size="s"
      closeOnOutside
      onCancel={cancel}
      primary={{label: 'Save', onSelect: vi.fn()}}
    >
      <span>Content</span>
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog', {name: 'Edit'});
  await userEvent.click(scrimOf(dialog));
  expect(cancel).toHaveBeenCalledOnce();
});

function scrimOf(surface: HTMLElement): HTMLElement {
  const scrim = surface.parentElement;
  if (scrim === null) throw new Error('No scrim');
  return scrim;
}

function appRoot(): Element {
  const root = screen.getByRole('button', {name: '새 예배'}).parentElement;
  if (root === null) throw new Error('No app root');
  return root;
}

describe('Dialog', () => {
  it('enters an empty surface-mode dialog through its actions in both tab directions', async () => {
    render(
      <Dialog
        title="목록 관리"
        size="m"
        initialFocus="surface"
        onCancel={vi.fn()}
        primary={{label: '완료', onSelect: vi.fn()}}
      >
        <span>목록</span>
      </Dialog>,
    );
    await userEvent.tab({shift: true});
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '완료'}),
    );
    act(() => screen.getByRole('dialog').focus());
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '닫기'}),
    );
  });

  it('starts in the first text field with its text selected', async () => {
    render(<NewService />);
    await openDialog();
    const field = screen.getByRole('textbox', {name: '메모'});
    expect(document.activeElement).toBe(field);
  });

  it('makes the app behind it inert until it closes', async () => {
    render(<NewService />);
    await openDialog();
    expect(appRoot().hasAttribute('inert')).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(appRoot().hasAttribute('inert')).toBe(false);
  });

  it('cancels with Esc, the close button, and 취소, and returns focus', async () => {
    const onCancel = vi.fn();
    render(<NewService onCancel={onCancel} />);
    await openDialog();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '새 예배'}),
    );
    await openDialog();
    await userEvent.click(screen.getByRole('button', {name: '닫기'}));
    await openDialog();
    await userEvent.click(screen.getByRole('button', {name: '취소'}));
    expect(onCancel).toHaveBeenCalledTimes(3);
  });

  it('submits on Ctrl+Enter and passes other modified Enter and Escape keys', async () => {
    const onCreate = vi.fn();
    const onCancel = vi.fn();
    render(<NewService onCreate={onCreate} onCancel={onCancel} />);
    await openDialog();
    const field = screen.getByRole('textbox', {name: '이름'});
    const keys = vi.fn();
    window.addEventListener('keydown', keys);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
      for (const key of ['Enter', 'Escape']) {
        if (key === 'Enter' && modifier === 'ctrlKey') continue;
        expect(fireEvent.keyDown(field, {key, [modifier]: true})).toBe(true);
      }
    }
    window.removeEventListener('keydown', keys);
    expect(keys).toHaveBeenCalledTimes(7);
    expect(onCreate).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', {name: '새 예배'})).toBeDefined();
    expect(fireEvent.keyDown(field, {key: 'Enter', ctrlKey: true})).toBe(false);
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('passes modified Escape from a notification while a dialog is open', async () => {
    const onCancel = vi.fn();
    render(<NewService onCancel={onCancel} />);
    await openDialog();
    const button = document.createElement('button');
    layerContainer('notification').append(button);
    button.focus();
    expect(fireEvent.keyDown(button, {key: 'Escape', ctrlKey: true})).toBe(
      true,
    );
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(button, {key: 'Escape'});
    expect(onCancel).toHaveBeenCalledOnce();
    button.remove();
  });

  it('leaves Enter and Esc to the IME while Korean input is composed', async () => {
    const onCreate = vi.fn();
    const onCancel = vi.fn();
    render(<NewService onCreate={onCreate} onCancel={onCancel} />);
    await openDialog();
    const name = screen.getByRole('textbox', {name: '이름'});
    fireEvent.keyDown(name, {key: 'Enter', isComposing: true});
    fireEvent.keyDown(name, {key: 'Process'});
    fireEvent.keyDown(name, {key: 'Escape', isComposing: true});
    expect(onCreate).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(name, {key: 'Enter'});
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('keeps focus inside and Esc working after a press on the scrim or its text', async () => {
    const onCancel = vi.fn();
    render(<NewService onCancel={onCancel} />);
    await openDialog();
    const dialog = screen.getByRole('dialog');
    const field = document.activeElement;
    expect(dialog.contains(field)).toBe(true);
    await userEvent.pointer({keys: '[MouseLeft]', target: scrimOf(dialog)});
    expect(document.activeElement).toBe(field);
    await userEvent.pointer({
      keys: '[MouseLeft]',
      target: screen.getByRole('heading', {name: '새 예배'}),
    });
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('keeps Enter in a multiline field', async () => {
    const onCreate = vi.fn();
    render(<NewService onCreate={onCreate} />);
    await openDialog();
    await userEvent.keyboard('{Enter}');
    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', {name: '메모'})).toHaveProperty(
      'value',
      '\n',
    );
  });

  it.each([true, false])(
    'uses the first list tab stop when disabled is %s',
    disabled => {
      render(
        <Dialog
          title="Edit"
          size="s"
          initialFocus="primary"
          onCancel={vi.fn()}
          primary={{label: 'Save', disabled, onSelect: vi.fn()}}
        >
          <button type="button">Other</button>
          <div role="listbox">
            <div role="option" aria-selected={false} tabIndex={-1}>
              First
            </div>
            <div role="option" aria-selected tabIndex={0}>
              Selected
            </div>
          </div>
        </Dialog>,
      );
      expect(document.activeElement).toBe(
        screen.getByText(disabled ? 'Selected' : 'Save'),
      );
    },
  );

  it('skips the close button when there is no list and the primary is disabled', () => {
    render(
      <Dialog
        title="Edit"
        size="s"
        onCancel={vi.fn()}
        primary={{label: 'Save', disabled: true, onSelect: vi.fn()}}
      >
        <button type="button">Other</button>
      </Dialog>,
    );
    expect(document.activeElement).toBe(screen.getByText('Other'));
  });

  it('shows a disabled primary action reason on hover and keyboard focus', async () => {
    const select = vi.fn();
    render(
      <Dialog
        title="Edit"
        size="s"
        onCancel={vi.fn()}
        primary={{
          label: 'Save',
          disabled: true,
          title: 'Choose a screen',
          onSelect: select,
        }}
      >
        <span>Content</span>
      </Dialog>,
    );
    const button = screen.getByRole('button', {name: 'Save'});
    expect((await hoverForTooltip(button))?.textContent).toBe(
      'Choose a screen',
    );
    resetTooltips();
    const clock = installMockClock();
    vi.spyOn(button, 'matches').mockReturnValue(true);
    fireEvent.focus(button);
    await letTimePass(clock, TOOLTIP_DELAY_MS);
    expect(screen.getByRole('tooltip').textContent).toBe('Choose a screen');
    fireEvent.click(button);
    expect(select).not.toHaveBeenCalled();
    resetTooltips();
  });

  it('ignores Enter while the primary button is disabled', async () => {
    const onCreate = vi.fn();
    render(<NewService onCreate={onCreate} createDisabled />);
    await openDialog();
    await userEvent.click(screen.getByRole('textbox', {name: '이름'}));
    await userEvent.keyboard('{Enter}');
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('keeps Tab inside the dialog', async () => {
    render(<NewService />);
    await openDialog();
    const close = screen.getByRole('button', {name: '닫기'});
    const create = screen.getByRole('button', {name: '만들기'});
    create.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(close);
    await userEvent.tab({shift: true});
    expect(document.activeElement).toBe(create);
  });

  it('lets the 지우기 keys reach the window', async () => {
    const onWindowKey = vi.fn();
    const listener = (event: KeyboardEvent): void => {
      if (!event.defaultPrevented) onWindowKey(event.key);
    };
    window.addEventListener('keydown', listener);
    render(<NewService />);
    await openDialog();
    await userEvent.keyboard('{F2}');
    window.removeEventListener('keydown', listener);
    expect(onWindowKey).toHaveBeenCalledWith('F2');
  });

  it('draws a list box with a select-all checkbox', () => {
    render(
      <DialogBox
        title="예배 순서"
        meta="항목 9개"
        checkAll={{checked: 'mixed', onChange: () => {}}}
      >
        <span>찬양</span>
      </DialogBox>,
    );
    expect(
      screen
        .getByRole('checkbox', {name: '예배 순서'})
        .getAttribute('aria-checked'),
    ).toBe('mixed');
    expect(screen.getByText('항목 9개')).toBeDefined();
  });
});

function Overwrite({
  onCancel = () => {},
  onOverwrite = () => {},
}: {
  readonly onCancel?: () => void;
  readonly onOverwrite?: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      icon="song"
      title="‘만복의 근원 하나님’ 곡이 이미 있습니다. 덮어쓰시겠습니까?"
      meta={['라이브러리 곡 슬라이드 4개, 10월 20일 수정']}
      onCancel={onCancel}
      actions={[
        {label: '새 곡으로 저장', onSelect: () => {}},
        {label: '덮어쓰기', primary: true, onSelect: onOverwrite},
      ]}
    />
  );
}

describe('AlertDialog', () => {
  it('adds overflowing details to the focus cycle and releases its observers', async () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    let resize: (() => void) | undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        disconnect = disconnect;
        constructor(measure: () => void) {
          resize = measure;
        }
      },
    );
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(200);
    const scrollHeight = vi
      .spyOn(Element.prototype, 'scrollHeight', 'get')
      .mockReturnValue(100);
    const onOverwrite = vi.fn();
    const view = render(<Overwrite onOverwrite={onOverwrite} />);
    expect(screen.queryByRole('region', {name: '내용 확인'})).toBeNull();
    expect(observe).toHaveBeenCalledTimes(2);
    scrollHeight.mockReturnValue(400);
    act(() => resize?.());
    const details = screen.getByRole('region', {name: '내용 확인'});
    expect(details.tabIndex).toBe(0);
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '덮어쓰기'}),
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(details);
    scrollHeight.mockReturnValue(100);
    act(() => resize?.());
    expect(screen.queryByRole('region', {name: '내용 확인'})).toBeNull();
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '취소'}),
    );
    expect(onOverwrite).not.toHaveBeenCalled();
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('asks its question and starts on the primary button', () => {
    render(<Overwrite />);
    const alert = screen.getByRole('alertdialog', {
      name: '‘만복의 근원 하나님’ 곡이 이미 있습니다. 덮어쓰시겠습니까?',
      description: '라이브러리 곡 슬라이드 4개, 10월 20일 수정',
    });
    expect(alert.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '덮어쓰기'}),
    );
    expect(screen.queryByRole('button', {name: '닫기'})).toBeNull();
  });

  it('keeps focus on its button and Esc working after a press on the scrim', async () => {
    const onCancel = vi.fn();
    render(<Overwrite onCancel={onCancel} />);
    const alert = screen.getByRole('alertdialog');
    await userEvent.pointer({keys: '[MouseLeft]', target: scrimOf(alert)});
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '덮어쓰기'}),
    );
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('presses the escape action with Esc when there is no 취소', async () => {
    const onRestart = vi.fn();
    const onRestore = vi.fn();
    render(
      <AlertDialog
        icon="history"
        title="끊긴 곳부터 이어서 하시겠습니까?"
        meta={['10월 25일 오전 11:26']}
        actions={[
          {label: '새로 시작', escape: true, onSelect: onRestart},
          {label: '이어서 하기', primary: true, onSelect: onRestore},
        ]}
        list={{
          label: '이어서 할 항목',
          children: (
            <Checkbox aria-label="화면 출력" checked onChange={() => {}} />
          ),
        }}
      />,
    );
    expect(screen.getByRole('group', {name: '이어서 할 항목'})).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('makes a dialog under it inert while it is open', () => {
    const {rerender} = render(
      <Dialog
        title="편집"
        size="m"
        onCancel={() => {}}
        primary={{label: '저장', onSelect: () => {}}}
      >
        <span>본문</span>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog');
    rerender(
      <>
        <Dialog
          title="편집"
          size="m"
          onCancel={() => {}}
          primary={{label: '저장', onSelect: () => {}}}
        >
          <span>본문</span>
        </Dialog>
        <Overwrite />
      </>,
    );
    expect(dialog.hasAttribute('inert')).toBe(true);
    expect(screen.getByRole('alertdialog').closest('[inert]')).toBeNull();
  });
});

describe('enterPressesPrimary', () => {
  it('leaves Enter to buttons, multiline fields, and lists', () => {
    const button = document.createElement('button');
    const textarea = document.createElement('textarea');
    const list = document.createElement('div');
    list.setAttribute('role', 'listbox');
    const option = document.createElement('div');
    list.append(option);
    expect(enterPressesPrimary(button, false)).toBe(false);
    expect(enterPressesPrimary(textarea, false)).toBe(false);
    expect(enterPressesPrimary(option, false)).toBe(false);
  });

  it('presses the primary button from text fields and checkboxes', () => {
    const input = document.createElement('input');
    const checkbox = document.createElement('button');
    checkbox.setAttribute('role', 'checkbox');
    expect(enterPressesPrimary(input, false)).toBe(true);
    expect(enterPressesPrimary(checkbox, true)).toBe(true);
    expect(enterPressesPrimary(input, true)).toBe(false);
  });
});
