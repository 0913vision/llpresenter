import {settingsDocument} from '@fixtures/core/settingsDocument';
import {emptyLayers} from '@core/schema/live/live';
import {installMockClock} from '@fixtures/mockClock';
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
import {screensDocument, CAPTIONS_ID} from '@fixtures/core/screenDocuments';
import {useShowToolTab} from '@renderer/features/tools/showToolTab';
import {MessageTab} from '@renderer/features/tools/messages/MessageTab';
import {stageFixture} from '@fixtures/renderer/features/tools/stageTesting';

const first = {
  id: '00000000-0000-4000-8000-000000000021',
  name: '차량 이동',
  icon: 'msg',
  text: '{차량 번호} 차량 이동 부탁드립니다',
};
const second = {
  id: '00000000-0000-4000-8000-000000000022',
  name: '안내',
  icon: 'user',
  text: '{이름} 안내석으로 와 주세요',
  targets: [CAPTIONS_ID],
  duration: 45,
};

function messageFixture(templates: readonly object[] = [first, second]) {
  const fixture = stageFixture();
  fixture.documents.set('messages', settingsDocument('messages', {templates}));
  return {
    ...fixture,
    pushMessages(templates: readonly object[], revision: number): void {
      act(() =>
        fixture.push(settingsDocument('messages', {templates}, revision)),
      );
    },
  };
}

function sendButton(): HTMLElement {
  return within(screen.getByRole('dialog')).getByRole('button', {
    name: '보내기',
  });
}
function preview(): HTMLElement {
  return screen.getByRole('status', {name: '메시지 미리보기'});
}
function fill(name: string, value: string): void {
  fireEvent.change(screen.getByRole('textbox', {name}), {target: {value}});
}
async function ready(): Promise<void> {
  await screen.findByRole('option', {name: '차량 이동'});
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  useShowToolTab.setState({tool: 'audio'});
});
afterEach(() => {
  cleanup();
  delete window.llp;
  vi.restoreAllMocks();
});

it('tabs through only the selected message and its two actions', async () => {
  messageFixture([
    first,
    second,
    {...second, id: '00000000-0000-4000-8000-000000000023', name: '종료'},
  ]);
  render(<MessageTab />);
  await ready();
  const list = screen.getByRole('listbox', {name: '메시지'});
  const [start, middle, last] = within(list).getAllByRole('option');
  if (!start || !middle || !last) throw new Error('Missing messages');
  const user = userEvent.setup();
  act(() => screen.getByLabelText('무대 메시지 보내기').focus());
  await user.tab();
  expect(document.activeElement).toBe(start);
  await user.keyboard('{End}{ArrowUp}');
  expect(document.activeElement).toBe(middle);
  const [menu, send] = within(middle).getAllByRole('button');
  for (const stop of [
    menu,
    send,
    screen.getByRole('button', {name: '새 메시지…'}),
  ]) {
    await user.tab();
    expect(document.activeElement).toBe(stop);
  }
  for (const row of [start, last]) {
    for (const button of within(row).getAllByRole('button')) {
      expect(button.tabIndex).toBe(-1);
    }
  }
});

it('shows the empty message list until a template arrives', async () => {
  const fixture = messageFixture([]);
  render(<MessageTab />);
  await screen.findByText('메시지 없음');
  fixture.pushMessages([first], 2);
  expect(screen.queryByText('메시지 없음')).toBeNull();
});

it('shows each sent message time and clears only that message', async () => {
  const clock = installMockClock();
  const fixture = messageFixture();
  const messageId = '00000000-0000-4000-8000-000000000031';
  fixture.live({
    layers: {
      ...emptyLayers(),
      message: {
        messageId,
        text: '진행 확인',
        items: [
          {
            messageId,
            text: '진행 확인',
            targets: 'all',
            excludedTargets: [],
            startedAt: Date.now(),
            expiresAt: Date.now() + 42_000,
          },
        ],
      },
    },
  });
  const {unmount} = render(<MessageTab />);
  await act(async () => undefined);
  const messages = screen.getByRole('list', {name: '표시 중인 메시지'});
  expect(within(messages).getByText('0:42')).toBeDefined();
  await act(() => clock.advance(1000));
  expect(within(messages).getByText('0:41')).toBeDefined();
  fireEvent.click(within(messages).getByRole('button', {name: '지우기'}));
  expect(fixture.send).toHaveBeenCalledExactlyOnceWith({
    type: 'overlay.clear',
    target: {kind: 'message', messageId},
  });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

async function openPrompt(name = first.name): Promise<void> {
  const row = await screen.findByRole('option', {name});
  fireEvent.click(within(row).getByRole('button', {name: '보내기…'}));
}

it('prompts for required tokens only when sending and uses the saved defaults', async () => {
  const fixture = messageFixture();
  render(<MessageTab />);
  await ready();
  expect(screen.queryByRole('textbox', {name: '차량 번호'})).toBeNull();
  await openPrompt();
  expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  fill('차량 번호', '   ');
  fireEvent.click(sendButton());
  expect(fixture.send).not.toHaveBeenCalled();
  fill('차량 번호', '12가 $&');
  expect(preview().textContent).toBe('12가 $& 차량 이동 부탁드립니다');
  fireEvent.click(sendButton());
  expect(fixture.send).toHaveBeenCalledExactlyOnceWith({
    type: 'message.send',
    templateId: first.id,
    text: '12가 $& 차량 이동 부탁드립니다',
    targets: 'all',
    duration: null,
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  await openPrompt(second.name);
  fill('이름', '안내');
  fireEvent.click(sendButton());
  expect(fixture.send).toHaveBeenLastCalledWith({
    type: 'message.send',
    templateId: second.id,
    text: '안내 안내석으로 와 주세요',
    targets: [CAPTIONS_ID],
    duration: 45,
  });
  expect(fixture.edit).not.toHaveBeenCalled();
});

it('cancels the token prompt and refuses missing targets', async () => {
  const fixture = messageFixture();
  render(<MessageTab />);
  await openPrompt();
  fill('차량 번호', '12가');
  act(() => fixture.push(settingsDocument('screens', {screens: []}, 2)));
  expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  act(() => fixture.push(screensDocument(3)));
  expect(sendButton().getAttribute('aria-disabled')).not.toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '취소'}));
  expect(fixture.send).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('sends literal templates directly and marks only the originating row even with identical text', async () => {
  const text = 'Announcement';
  const fixture = messageFixture([
    {...first, text},
    {...second, text},
  ]);
  render(<MessageTab />);
  const row = await screen.findByRole('option', {name: first.name});
  fireEvent.click(within(row).getByRole('button', {name: '보내기'}));
  expect(fixture.send).toHaveBeenCalledExactlyOnceWith({
    type: 'message.send',
    templateId: first.id,
    text,
    targets: 'all',
    duration: null,
  });
  const messageId = '00000000-0000-4000-8000-000000000031';
  act(() =>
    fixture.live({
      layers: {
        ...emptyLayers(),
        message: {
          messageId,
          text,
          items: [
            {
              messageId,
              templateId: first.id,
              text,
              targets: 'all',
              excludedTargets: [],
              startedAt: Date.now(),
              expiresAt: null,
            },
          ],
        },
      },
    }),
  );
  expect(row.getAttribute('data-state')).toBe('live');
  const other = screen.getByRole('option', {name: second.name});
  expect(other.getAttribute('data-state')).toBeNull();
  expect(within(other).getByRole('button', {name: '보내기'})).toBeDefined();
  fireEvent.click(within(row).getByRole('button', {name: '지우기'}));
  expect(fixture.send).toHaveBeenLastCalledWith({
    type: 'overlay.clear',
    target: {kind: 'message', messageId},
  });
  act(() => fixture.live({layers: emptyLayers()}));
  expect(within(row).getByRole('button', {name: '보내기'})).toBeDefined();
});

it('validates token expansion and exact names', async () => {
  const fixture = messageFixture([{...first, text: '{toString}{toString}'}]);
  render(<MessageTab />);
  await openPrompt();
  fill('toString', 'x'.repeat(2001));
  expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  fill('toString', 'x'.repeat(2000));
  fireEvent.click(sendButton());
  expect(fixture.send).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({text: 'x'.repeat(4000)}),
  );
});

it('reports failed settings reads and releases subscriptions', async () => {
  const fixture = messageFixture();
  const problem = vi.fn();
  const read = fixture.get.getMockImplementation();
  fixture.get.mockImplementation(request =>
    request.name === 'messages' || read === undefined
      ? Promise.reject(new Error('Invented read failure'))
      : read(request),
  );
  const view = render(<MessageTab onProblem={problem} />);
  await waitFor(() => expect(problem).toHaveBeenCalledOnce());
  expect(fixture.log).toHaveBeenCalledOnce();
  expect(screen.queryByRole('option', {name: first.name})).toBeNull();
  view.unmount();
  expect(fixture.count()).toBe(0);
  expect(fixture.send).not.toHaveBeenCalled();
});
