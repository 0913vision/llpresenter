import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {installMockClock} from '@fixtures/mockClock';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {modalStack} from '@renderer/ui/popups/modalStack';
import {
  NOTICE_LIFETIME_MS,
  NotificationCard,
  NotificationStack,
  PASSING_WARNING_LIFETIME_MS,
} from '@renderer/ui/popups/Notification';
import {
  removeNotice,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';
import {letTimePass, resetTooltips} from '@fixtures/renderer/ui/tooltipTesting';

afterEach(resetTooltips);

const lost: Notice = {
  key: 'screen:stage',
  kind: 'warning',
  icon: 'plug',
  title: '무대 모니터 연결 끊김',
  time: '11:24',
  meta: ['모니터 3', '창으로 표시 중'],
  actions: [
    {icon: 'refresh', label: '모니터 다시 찾기', onSelect: () => {}},
    {icon: 'open', label: '창 보기', onSelect: () => {}},
  ],
};

const back: Notice = {
  key: 'screen:main',
  kind: 'info',
  icon: 'monitor',
  title: '본 모니터가 다시 연결되었습니다.',
  time: '11:26',
  meta: ['모니터 2'],
};

function Stack({
  initial,
  onWarningHeightChange,
  fallbackFocus,
}: {
  readonly initial: readonly Notice[];
  readonly onWarningHeightChange?: (height: number) => void;
  readonly fallbackFocus?: () => void;
}): JSX.Element {
  const [notices, setNotices] = useState(initial);
  return (
    <NotificationStack
      notices={notices}
      {...(fallbackFocus && {fallbackFocus})}
      onClose={key => setNotices(removeNotice(notices, key))}
      onWarningHeightChange={onWarningHeightChange}
    />
  );
}

describe('NotificationCard', () => {
  it('raises a warning as an alert named by its title', () => {
    render(<NotificationCard notice={lost} onClose={() => {}} />);
    const alert = screen.getByRole('alert', {name: '무대 모니터 연결 끊김'});
    expect(alert.getAttribute('data-state')).toBe('warning');
    expect(alert.textContent).toContain('11:24');
    expect(screen.getByRole('img', {name: '에서'})).toBeDefined();
  });

  it('closes a resolved notice and releases its listener', () => {
    const stop = vi.fn();
    const onClose = vi.fn();
    const subscribe = vi.fn<(resolve: () => void) => () => void>(() => stop);
    const view = render(
      <NotificationCard
        notice={{...back, subscribeUntilResolved: subscribe}}
        onClose={onClose}
      />,
    );
    expect(onClose).not.toHaveBeenCalled();
    subscribe.mock.calls[0]?.[0]();
    expect(onClose).toHaveBeenCalledWith(back.key);
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('reports information as a status', () => {
    render(<NotificationCard notice={back} onClose={() => {}} />);
    expect(
      screen.getByRole('status', {name: '본 모니터가 다시 연결되었습니다.'}),
    ).toBeDefined();
  });

  it.each(['창 보기', '알림 닫기'])(
    'keeps focus on the row when clicking %s',
    async name => {
      render(
        <>
          <button type="button">Row</button>
          <NotificationCard notice={lost} onClose={vi.fn()} />
        </>,
      );
      const row = screen.getByRole('button', {name: 'Row'});
      row.focus();
      await userEvent.click(screen.getByRole('button', {name}));
      expect(document.activeElement).toBe(row);
    },
  );

  it.each(['창 보기', '알림 닫기'])(
    'returns focus to the row after keyboard activation of %s',
    async name => {
      const activated = vi.fn();
      render(
        <>
          <button type="button">Row</button>
          <NotificationCard
            notice={{
              ...lost,
              actions: [{icon: 'open', label: '창 보기', onSelect: activated}],
            }}
            onClose={activated}
          />
        </>,
      );
      const row = screen.getByRole('button', {name: 'Row'});
      row.focus();
      await userEvent.tab();
      if (name === '알림 닫기') await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByRole('button', {name}));
      await userEvent.keyboard('{Enter}');
      expect(activated).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(row);
    },
  );

  it('runs an action and closes from its close button', async () => {
    const onSelect = vi.fn<() => void>();
    const onClose = vi.fn<(key: string) => void>();
    render(
      <NotificationCard
        notice={{
          ...lost,
          actions: [{icon: 'open', label: '창 보기', onSelect}],
        }}
        onClose={onClose}
      />,
    );
    await userEvent.click(screen.getByRole('button', {name: '창 보기'}));
    await userEvent.click(screen.getByRole('button', {name: '알림 닫기'}));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledWith('screen:stage');
  });

  it('closes information after six seconds and keeps a warning', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    render(
      <>
        <NotificationCard notice={back} onClose={onClose} />
        <NotificationCard notice={lost} onClose={onClose} />
      </>,
    );
    await letTimePass(clock, NOTICE_LIFETIME_MS - 1);
    expect(onClose).not.toHaveBeenCalled();
    await letTimePass(clock, 1);
    expect(onClose.mock.calls).toEqual([['screen:main']]);
    await letTimePass(clock, NOTICE_LIFETIME_MS * 10);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes the warning about one failed action after twelve seconds', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    render(
      <NotificationCard
        notice={warningNotice(
          'bible-panel:translation',
          '역본을 불러오지 못했습니다.',
        )}
        onClose={onClose}
      />,
    );
    await letTimePass(clock, PASSING_WARNING_LIFETIME_MS - 1);
    expect(onClose).not.toHaveBeenCalled();
    await letTimePass(clock, 1);
    expect(onClose.mock.calls).toEqual([['bible-panel:translation']]);
  });

  it('keeps persistent information available until replaced', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    render(
      <NotificationCard
        notice={{...back, persistent: true}}
        onClose={onClose}
      />,
    );
    await letTimePass(clock, NOTICE_LIFETIME_MS * 2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('waits while the pointer is over it and counts six seconds again after', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    render(<NotificationCard notice={back} onClose={onClose} />);
    const card = screen.getByRole('status');
    await letTimePass(clock, NOTICE_LIFETIME_MS - 1000);
    fireEvent.pointerOver(card);
    await letTimePass(clock, NOTICE_LIFETIME_MS * 2);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerOut(card);
    await letTimePass(clock, NOTICE_LIFETIME_MS - 1);
    expect(onClose).not.toHaveBeenCalled();
    await letTimePass(clock, 1);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('waits while focus is inside it', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    render(
      <>
        <NotificationCard notice={back} onClose={onClose} />
        <button type="button">밖</button>
      </>,
    );
    screen.getByRole('button', {name: '알림 닫기'}).focus();
    await letTimePass(clock, NOTICE_LIFETIME_MS * 2);
    expect(onClose).not.toHaveBeenCalled();
    screen.getByRole('button', {name: '밖'}).focus();
    await letTimePass(clock, NOTICE_LIFETIME_MS);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('NotificationStack', () => {
  it('never takes focus from the field being typed in when a warning card arrives', () => {
    const {rerender} = render(
      <>
        <input aria-label="메모" />
        <NotificationStack notices={[]} onClose={() => {}} />
      </>,
    );
    const field = screen.getByRole('textbox', {name: '메모'});
    field.focus();

    rerender(
      <>
        <input aria-label="메모" />
        <NotificationStack notices={[lost]} onClose={() => {}} />
      </>,
    );

    expect(screen.getByRole('alert')).toBeDefined();
    expect(document.activeElement).toBe(field);
  });

  it('shows its cards first in the page, outside a dialog that makes the app inert', () => {
    render(<Stack initial={[lost, back]} />);
    const layer = screen.getByRole('alert').closest('[data-llp-layer]');
    expect(layer?.getAttribute('data-llp-layer')).toBe('notification');
    expect(document.body.firstElementChild).toBe(layer);
    const dialog = document.createElement('div');
    document.body.append(dialog);
    const close = modalStack.push(dialog);
    expect(layer?.hasAttribute('inert')).toBe(false);
    close();
    dialog.remove();
  });

  it('gives an information card that replaces another its full six seconds', async () => {
    const clock = installMockClock();
    const onClose = vi.fn<(key: string) => void>();
    const {rerender} = render(
      <NotificationStack notices={[back]} onClose={onClose} />,
    );
    await letTimePass(clock, NOTICE_LIFETIME_MS - 1000);
    const again: Notice = {...back, time: '11:31'};
    rerender(<NotificationStack notices={[again]} onClose={onClose} />);
    await letTimePass(clock, NOTICE_LIFETIME_MS - 1);
    expect(onClose).not.toHaveBeenCalled();
    await letTimePass(clock, 1);
    expect(onClose.mock.calls).toEqual([['screen:main']]);
  });

  it('joins the Tab cycle of an open dialog, before the dialog', async () => {
    render(
      <>
        <NotificationStack notices={[lost]} onClose={() => {}} />
        <Dialog
          title="새 예배"
          size="s"
          onCancel={() => {}}
          primary={{label: '만들기', onSelect: () => {}}}
        >
          본문
        </Dialog>
      </>,
    );
    const button = (name: string): HTMLElement =>
      screen.getByRole('button', {name});
    const order = ['모니터 다시 찾기', '창 보기', '알림 닫기', '닫기', '취소'];
    button('만들기').focus();
    for (const name of order) {
      await userEvent.tab();
      expect(document.activeElement).toBe(button(name));
    }
    for (const name of order.toReversed().slice(1)) {
      await userEvent.tab({shift: true});
      expect(document.activeElement).toBe(button(name));
    }
    await userEvent.tab({shift: true});
    expect(document.activeElement).toBe(button('만들기'));
  });

  it('cancels the open dialog once on Esc from a card, and the card stays', async () => {
    const onCancel = vi.fn();
    render(
      <>
        <NotificationStack notices={[lost]} onClose={() => {}} />
        <Dialog
          title="새 예배"
          size="s"
          onCancel={onCancel}
          primary={{label: '만들기', onSelect: () => {}}}
        >
          본문
        </Dialog>
      </>,
    );
    screen.getByRole('button', {name: '창 보기'}).focus();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toBeDefined();
  });

  it('takes a closed card off', async () => {
    render(<Stack initial={[lost, back]} />);
    await userEvent.click(
      screen.getAllByRole('button', {name: '알림 닫기'})[0] ?? document.body,
    );
    expect(screen.queryByRole('alert')).toBe(null);
    expect(screen.getByRole('status')).toBeDefined();
  });

  it('reports how far the warning cards reach, and 0 without one', async () => {
    const tops: Readonly<Record<string, DOMRect>> = {
      alert: new DOMRect(0, 90, 480, 96),
      status: new DOMRect(0, 190, 480, 60),
    };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement): DOMRect {
        return (
          tops[this.getAttribute('role') ?? ''] ?? new DOMRect(0, 90, 480, 160)
        );
      },
    );
    const onHeight = vi.fn<(height: number) => void>();
    render(<Stack initial={[lost, back]} onWarningHeightChange={onHeight} />);
    expect(onHeight).toHaveBeenLastCalledWith(96);
    const alert = screen.getByRole('alert');
    const close = alert.querySelector('button[aria-label="알림 닫기"]');
    if (close === null) throw new Error('No close button');
    await userEvent.click(close);
    expect(onHeight).toHaveBeenLastCalledWith(0);
    expect(onHeight).toHaveBeenCalledTimes(2);
  });
});

it.each([0, 1])(
  'moves to the other close button from notice %i and then returns to the row',
  async index => {
    render(
      <>
        <button type="button">Row</button>
        <Stack initial={[lost, back]} />
      </>,
    );
    const row = screen.getByRole('button', {name: 'Row'});
    const buttons = screen.getAllByRole('button', {name: '알림 닫기'});
    row.focus();
    buttons[index]?.focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(buttons[1 - index]);
    await userEvent.keyboard(' ');
    expect(document.activeElement).toBe(row);
  },
);

it.each([1, 2])(
  'returns to the workspace after closing %i notices from the menu bar',
  async count => {
    render(
      <>
        <div role="menubar">
          <button type="button">파일</button>
        </div>
        <button type="button">Slides</button>
        <Stack
          initial={[lost, back].slice(0, count)}
          fallbackFocus={() =>
            screen.getByRole('button', {name: 'Slides'}).focus()
          }
        />
      </>,
    );
    const [first, second] = screen.getAllByRole('button', {name: '알림 닫기'});
    screen.getByRole('button', {name: '파일'}).focus();
    first?.focus();
    if (second) {
      await userEvent.keyboard('{Enter}');
      expect(document.activeElement).toBe(second);
    }
    await userEvent.keyboard(' ');
    expect(screen.queryByRole('button', {name: '알림 닫기'})).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: 'Slides'}),
    );
  },
);

it('returns to the slide grid when the only notice has no prior focus', async () => {
  render(
    <>
      <button type="button">Slides</button>
      <NotificationStack
        notices={[back]}
        onClose={vi.fn()}
        fallbackFocus={() =>
          screen.getByRole('button', {name: 'Slides'}).focus()
        }
      />
    </>,
  );
  screen.getByRole('button', {name: '알림 닫기'}).focus();
  await userEvent.keyboard(' ');
  expect(document.activeElement).toBe(
    screen.getByRole('button', {name: 'Slides'}),
  );
});
