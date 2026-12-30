import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {createServiceId} from '@core/schema/common/ids';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import type {Service} from '@core/schema/services/service';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {YoutubeTab} from '@renderer/features/tools/youtube/YoutubeTab';
import {useOpenService} from '@renderer/session/service/openService';

const SERVICE_ID = createServiceId('f144baf0-9751-4d7d-a743-4ab5d4d437a1');
const SERVICE: Service = {
  format: 'llservice',
  schemaVersion: 1,
  id: SERVICE_ID,
  name: '예배 A',
  youtube: {
    title: '{예배} {월}/{일}',
    description: '{설교 제목}',
    privacy: 'private',
  },
  order: [],
};
const READY: YoutubeState = {
  signedIn: true,
  streams: [],
  streamId: 'stream',
  health: 'noData',
};
const CREATED: YoutubeState = {
  ...READY,
  broadcastId: 'broadcast',
  serviceId: SERVICE_ID,
  lifecycle: 'ready',
  title: '방송 A',
  description: '',
  privacy: 'unlisted',
  link: 'https://youtu.be/broadcast',
};
const OTHER_SERVICE: Service = {
  ...SERVICE,
  id: createServiceId('83085a8b-0116-4cea-b446-89daa79f6755'),
  name: '예배 B',
};
const OTHER_BROADCAST: YoutubeState = {
  ...CREATED,
  serviceId: OTHER_SERVICE.id,
  serviceName: OTHER_SERVICE.name,
  title: '방송 B',
};

function mount(state: YoutubeState, result: YoutubeReply = {ok: true, state}) {
  const command = vi
    .fn<(request: YoutubeCommand) => Promise<YoutubeReply>>()
    .mockResolvedValue(result);
  const openPreferences = vi.fn();
  const subscribe = vi.fn<
    (listener: (snapshot: YoutubeState) => void) => () => void
  >(() => () => undefined);
  const openTemplateHelp = vi.fn();
  const refreshBroadcast = vi.fn();
  const hideBroadcast = vi.fn();
  const edit = vi
    .fn<(request: ContentEdit) => Promise<EditResult>>()
    .mockResolvedValue({
      ok: true,
      value: {id: SERVICE_ID, revision: 2},
    });
  window.llp = mockLlpApi({
    youtube: {
      openTemplateHelp,
      refreshBroadcast,
      hideBroadcast,
      state: async () => state,
      command,
      subscribe,
    },
    window: {openPreferences},
    services: {
      get: async () => ({revision: 1, access: 'editable', service: SERVICE}),
    },
    content: {edit},
  });
  useOpenService.setState({service: SERVICE});
  render(<YoutubeTab />);
  return {
    command,
    edit,
    openPreferences,
    openTemplateHelp,
    refreshBroadcast,
    hideBroadcast,
    subscribe,
  };
}

afterEach(() => {
  cleanup();
  useOpenService.setState({service: null});
  delete window.llp;
  vi.restoreAllMocks();
});

it.each(['created', 'ready', undefined, 'complete'] as const)(
  'offers a new broadcast when another service has lifecycle %s',
  async lifecycle => {
    const {command} = mount(
      {...OTHER_BROADCAST, lifecycle},
      {
        ok: true,
        state: CREATED,
      },
    );
    await userEvent.click(
      await screen.findByRole('button', {name: '방송 생성'}),
    );
    expect(command).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({kind: 'create', serviceId: SERVICE_ID}),
    );
    await screen.findByRole('button', {name: '링크 복사'});
    act(() => useOpenService.setState({service: OTHER_SERVICE}));
    expect(
      await screen.findByRole('button', {name: '방송 생성'}),
    ).toBeDefined();
    expect(screen.queryByRole('button', {name: '링크 복사'})).toBeNull();
  },
);

it.each([
  {...OTHER_BROADCAST, lifecycle: 'testing'},
  {...OTHER_BROADCAST, lifecycle: 'testStarting'},
  {...OTHER_BROADCAST, lifecycle: 'live'},
  {...OTHER_BROADCAST, lifecycle: 'liveStarting'},
  {...OTHER_BROADCAST, work: {broadcastStart: {id: 1, phase: 'running'}}},
  {
    ...OTHER_BROADCAST,
    lifecycle: 'complete',
    work: {broadcastStop: {id: 1, phase: 'running'}},
  },
] satisfies YoutubeState[])(
  'names the other service and its broadcast while on air or transitioning (%#)',
  async state => {
    mount(state);
    await screen.findByText('‘예배 B’의 ‘방송 B’ 방송이 진행 중입니다.');
    expect(screen.queryByRole('button', {name: '방송 생성'})).toBeNull();
  },
);

it('reports when the tab opens or closes and shows one quota pause message', async () => {
  const {refreshBroadcast, hideBroadcast} = mount({
    ...CREATED,
    quotaResetAt: Date.parse('2026-12-14T08:00:00Z'),
  });
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toMatch(
    /YouTube 일일 요청 한도에 도달했으므로 .+까지 방송 상태를 자동으로 확인할 수 없습니다\./,
  );
  expect(refreshBroadcast).toHaveBeenCalledTimes(1);
  expect(hideBroadcast).not.toHaveBeenCalled();
  cleanup();
  expect(hideBroadcast).toHaveBeenCalledTimes(1);
});

it.each(['알려진 제목', undefined])(
  'shows unknown status and available metadata for a partial broadcast (%s)',
  async title => {
    const {subscribe} = mount({...CREATED, title, lifecycle: undefined});
    await screen.findByText('알 수 없음');
    const titleField = screen.getByRole('textbox', {name: '방송 제목'});
    expect(titleField).toHaveProperty('value', title ?? '');
    expect(screen.queryByText('방송 상태를 불러오는 중입니다.')).toBeNull();
    expect(screen.getByRole('button', {name: '링크 복사'})).toBeDefined();
    const publish = subscribe.mock.calls[0]?.[0];
    expect(publish).toBeDefined();
    act(() => publish?.(READY));
    await screen.findByRole('button', {name: '방송 생성'});
  },
);

it.each([
  [{...READY, signedIn: false}, 'Google에 로그인하십시오.'],
  [
    {signedIn: true, streams: [], health: 'noData'} satisfies YoutubeState,
    '스트림을 선택하십시오.',
  ],
] as const)('opens settings from an unavailable tab', async (state, label) => {
  const {openPreferences, command} = mount(state);
  await screen.findByText(label);
  expect(screen.queryByRole('button', {name: '방송 생성'})).toBeNull();
  await userEvent.click(screen.getByRole('button', {name: '환경설정…'}));
  expect(openPreferences).toHaveBeenCalledWith('youtube');
  expect(command).not.toHaveBeenCalled();
});

it('saves raw service text and creates the broadcast from the filled preview', async () => {
  const {command, edit} = mount(READY);
  const title = await screen.findByRole<HTMLInputElement>('textbox', {
    name: '방송 제목',
  });
  expect(title.value).toBe('{예배} {월}/{일}');
  expect(
    screen.getByRole('status', {name: '방송 제목 미리보기'}).textContent,
  ).toMatch(/^예배 A [1-9]\d?\/[1-9]\d?$/);
  expect(
    screen.getByRole<HTMLTextAreaElement>('textbox', {name: '방송 설명'}).value,
  ).toBe('{설교 제목}');
  fireEvent.change(title, {target: {value: '{예배} 방송'}});
  await userEvent.click(screen.getByRole('button', {name: '방송 생성'}));
  await waitFor(() => expect(command).toHaveBeenCalledOnce());
  expect(edit).toHaveBeenCalledWith({
    type: 'service.update',
    baseRevision: 1,
    service: {
      ...SERVICE,
      youtube: {
        title: '{예배} 방송',
        description: '{설교 제목}',
        privacy: 'private',
      },
    },
  });
  expect(command.mock.calls[0]?.[0]).toMatchObject({
    kind: 'create',
    serviceId: SERVICE_ID,
    directStart: true,
    settings: {title: '예배 A 방송', privacy: 'private'},
  });
});

it('offers Studio for the new broadcast and leaves chat unconfirmed after opening', async () => {
  const {command} = mount(READY, {ok: true, state: CREATED});
  const create = await screen.findByRole('button', {name: '방송 생성'});
  expect(
    screen.queryByRole('button', {name: 'YouTube Studio 열기'}),
  ).toBeNull();
  await userEvent.click(create);
  const openStudio = await screen.findByRole('button', {
    name: 'YouTube Studio 열기',
  });
  expect(command).toHaveBeenCalledTimes(1);
  await userEvent.click(openStudio);
  expect(command).toHaveBeenLastCalledWith({
    kind: 'openStudio',
    broadcastId: CREATED.broadcastId,
  });
  expect(screen.getByText('꺼짐 여부 미확인')).toBeTruthy();
});

it('offers Studio sign-in when chat could not be toggled without a session', async () => {
  const {command} = mount({
    ...CREATED,
    studioChat: {status: 'signed-out'},
    studioAccount: 'signed-out',
  });
  expect(await screen.findByText('스튜디오에 로그인하십시오.')).toBeTruthy();
  expect(
    screen.getByRole('button', {name: 'YouTube Studio 열기'}),
  ).toBeTruthy();
  await userEvent.click(screen.getByRole('button', {name: '스튜디오 로그인…'}));
  expect(command).toHaveBeenCalledExactlyOnceWith({kind: 'signInStudio'});
});

it.each([
  [{status: 'off'}, '꺼짐 확인'],
  [{status: 'on'}, '켜짐 확인'],
  [
    {status: 'failed', step: 'comments'},
    '댓글을 확인할 수 없습니다. (댓글 설정)',
  ],
] as const)(
  'shows comments status %o alongside live chat',
  async (studioComments, label) => {
    mount({...CREATED, studioChat: {status: 'off'}, studioComments});
    expect(await screen.findByText('댓글')).toBeDefined();
    expect(screen.getByText('실시간 채팅')).toBeDefined();
    expect(screen.getAllByText(label)).toHaveLength(
      label === '꺼짐 확인' ? 2 : 1,
    );
  },
);

it.each([
  [{status: 'off'}, '꺼짐 확인'],
  [{status: 'on'}, '켜짐 확인'],
  [
    {status: 'failed', step: 'verify'},
    '다시보기 설정을 확인할 수 없습니다. (저장 결과 확인)',
  ],
] as const)(
  'shows the replay status %o next to comments',
  async (studioReplay, value) => {
    mount({
      ...CREATED,
      studioChat: {status: 'off'},
      studioComments: {status: 'on'},
      studioReplay,
    });
    const replay = await screen.findByRole('group', {
      name: '라이브 스트림 종료 후 다시보기 일부 공개',
    });
    expect(within(replay).getByText(value)).toBeDefined();
    if (studioReplay.status === 'failed') {
      expect(screen.getByRole('button', {name: '다시 확인'})).toBeDefined();
    }
  },
);

it('keeps pending rows quiet before showing their running labels', async () => {
  vi.useFakeTimers();
  try {
    mount({
      ...CREATED,
      studioChat: {status: 'pending'},
      studioComments: {status: 'pending'},
      studioReplay: {status: 'pending'},
    });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('group', {name: '실시간 채팅'})).toBeTruthy();
    expect(screen.queryByText('끄는 중')).toBeNull();
    expect(screen.queryByText('확인 중')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(300));
    for (const name of ['실시간 채팅', '댓글']) {
      expect(
        within(screen.getByRole('group', {name})).getByRole('status')
          .textContent,
      ).toBe('끄는 중');
    }
    const replay = screen.getByRole('group', {
      name: '라이브 스트림 종료 후 다시보기 일부 공개',
    });
    expect(within(replay).getByRole('status').textContent).toBe('확인 중');
  } finally {
    vi.useRealTimers();
  }
});

it('shows the complete chat failure and a verified comments value', async () => {
  mount({
    ...CREATED,
    studioChat: {status: 'failed', step: 'verify'},
    studioComments: {status: 'off'},
  });
  const chat = await screen.findByRole('group', {name: '실시간 채팅'});
  const failed = within(chat).getByText(
    '채팅 설정을 확인할 수 없습니다. (저장 결과 확인)',
  );
  expect(failed.getAttribute('title')).toBeNull();
  expect(within(chat).queryByRole('status')).toBeNull();
  expect(
    within(screen.getByRole('group', {name: '댓글'})).getByText('꺼짐 확인'),
  ).toBeTruthy();
});

it('opens template help from each field and saves a typed variable without creating a broadcast', async () => {
  const {command, edit, openTemplateHelp} = mount(READY);
  const description = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: '방송 설명',
  });
  for (const field of ['방송 제목', '방송 설명', '카톡 문구']) {
    const name = `${field} 템플릿 도움말`;
    await userEvent.click(screen.getByRole('button', {name}));
    expect(screen.queryByRole('dialog', {name})).toBeNull();
  }
  expect(openTemplateHelp.mock.calls).toEqual([[], [], []]);
  expect(description.value).toBe('{설교 제목}');
  fireEvent.change(description, {target: {value: '[{예배}]'}});
  expect(description.value).toBe('[{예배}]');
  expect(
    screen.getByRole('status', {name: '방송 설명 미리보기'}).textContent,
  ).toBe('[예배 A]');
  await userEvent.click(screen.getByRole('button', {name: '공개 범위'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: '일부 공개'}));
  await userEvent.click(screen.getByRole('button', {name: '템플릿 저장'}));
  expect(edit).toHaveBeenCalledWith({
    type: 'service.update',
    baseRevision: 1,
    service: {
      ...SERVICE,
      youtube: {
        title: '{예배} {월}/{일}',
        description: '[{예배}]',
        privacy: 'unlisted',
      },
    },
  });
  expect(command).not.toHaveBeenCalled();
});

it('does not create a broadcast if saving the revised template is refused', async () => {
  const {command, edit} = mount(READY);
  edit.mockResolvedValue({
    ok: false,
    error: {reason: 'read-only', message: 'Read only'},
  });
  const title = await screen.findByRole('textbox', {name: '방송 제목'});
  fireEvent.change(title, {target: {value: 'Changed'}});
  await userEvent.click(screen.getByRole('button', {name: '방송 생성'}));
  expect((await screen.findByRole('alert')).textContent).toBe(
    '방송 템플릿을 저장할 수 없습니다.',
  );
  expect(command).not.toHaveBeenCalled();
});

it('saves the KakaoTalk template and copies its message once the broadcast has a link', async () => {
  const user = userEvent.setup();
  const {command, edit} = mount(READY, {ok: true, state: CREATED});
  edit.mockImplementation(async request => {
    if (request.type === 'service.update') {
      useOpenService.setState({service: request.service});
    }
    return {ok: true, value: {id: SERVICE_ID, revision: 2}};
  });
  const message = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: '카톡 문구',
  });
  const copy = () => screen.getByRole('button', {name: '카톡 공지 복사'});
  expect(message.value).toBe('');
  expect(copy().getAttribute('aria-disabled')).toBe('true');
  expect(
    screen
      .getByRole('button', {name: '템플릿 저장'})
      .getAttribute('aria-disabled'),
  ).toBe('true');
  const kakaoMessage = '{예배}\n{방송 링크}';
  fireEvent.change(message, {target: {value: kakaoMessage}});
  expect(
    screen.getByRole('status', {name: '카톡 문구 미리보기'}).textContent,
  ).toBe('예배 A\n');
  await user.click(screen.getByRole('button', {name: '템플릿 저장'}));
  expect(edit).toHaveBeenCalledWith({
    type: 'service.update',
    baseRevision: 1,
    service: {...SERVICE, youtube: {...SERVICE.youtube, kakaoMessage}},
  });
  expect(command).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', {name: '방송 생성'}));
  await screen.findByText('준비');
  expect(copy().getAttribute('aria-disabled')).toBeNull();
  await user.click(copy());
  expect(await navigator.clipboard.readText()).toBe(`예배 A\n${CREATED.link}`);
});

it('copies only the broadcast link for a service without a KakaoTalk template', async () => {
  const user = userEvent.setup();
  mount(CREATED);
  await user.click(await screen.findByRole('button', {name: '카톡 공지 복사'}));
  expect(await navigator.clipboard.readText()).toBe(CREATED.link);
  expect(screen.getByRole('button', {name: '복사했습니다'})).toBeDefined();
});

it('enables start only when a ready broadcast receives a signal', async () => {
  const {command, subscribe} = mount(CREATED);
  const start = await screen.findByRole('button', {name: '방송 시작'});
  expect(start.getAttribute('aria-disabled')).toBe('true');
  const publish = subscribe.mock.calls[0]?.[0];
  act(() => publish?.({...CREATED, signalActive: false, health: 'good'}));
  expect(screen.getByText('신호 없음')).toBeDefined();
  expect(start.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(start);
  expect(command).not.toHaveBeenCalled();
  act(() => publish?.({...CREATED, signalActive: true, health: 'good'}));
  expect(screen.getByText('좋음')).toBeDefined();
  expect(start.getAttribute('aria-disabled')).toBeNull();
});

it('shows a received signal and disables start on a live broadcast', async () => {
  mount({...CREATED, lifecycle: 'live', signalActive: true});
  expect(await screen.findByText('방송 신호 수신 중')).toBeDefined();
  expect(
    screen
      .getByRole('button', {name: '방송 시작'})
      .getAttribute('aria-disabled'),
  ).toBe('true');
});

it('copies the created link and shows a refused start reason', async () => {
  const user = userEvent.setup();
  const {command} = mount(
    {...CREATED, signalActive: true, health: 'good'},
    {
      ok: false,
      state: {...CREATED, signalActive: false},
      reason: '방송 신호가 없습니다.',
    },
  );
  await screen.findByText('준비');
  expect(screen.getByText('좋음')).toBeDefined();
  await user.click(screen.getByRole('button', {name: '링크 복사'}));
  expect(await navigator.clipboard.readText()).toBe(CREATED.link);
  await user.click(screen.getByRole('button', {name: '방송 시작'}));
  expect(command).toHaveBeenCalledWith({
    kind: 'transitionBroadcast',
    broadcastId: 'broadcast',
    action: 'start',
  });
  expect((await screen.findByRole('alert')).textContent).toBe(
    '방송 신호가 없습니다.',
  );
});

it('saves live visibility with the metadata and confirms stopping', async () => {
  const state: YoutubeState = {
    ...CREATED,
    lifecycle: 'live',
    health: 'good',
    signalActive: true,
  };
  const {command} = mount(state, {
    ok: true,
    state: {...state, privacy: 'private', title: '새 제목'},
  });
  await screen.findByText('라이브');
  expect(screen.getByText('좋음')).toBeDefined();
  expect(screen.queryByText('방송 신호')).toBeNull();
  expect(screen.queryByText('방송 신호 수신 중')).toBeNull();
  const title = screen.getByRole('textbox', {name: '방송 제목'});
  fireEvent.change(title, {target: {value: ''}});
  const save = screen.getByRole('button', {name: '저장'});
  await userEvent.click(save);
  expect((await screen.findByRole('alert')).textContent).toBe(
    '방송 제목을 입력하십시오.',
  );
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', {name: '되돌리기'}));
  expect(title).toHaveProperty('value', '방송 A');
  fireEvent.change(title, {target: {value: '새 제목'}});
  await userEvent.click(screen.getByRole('button', {name: '공개 범위'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: '비공개'}));
  expect(screen.getAllByText('변경됨')).toHaveLength(2);
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(save);
  expect(command).toHaveBeenCalledWith({
    kind: 'updateBroadcast',
    broadcastId: 'broadcast',
    title: '새 제목',
    description: '',
    privacy: 'private',
  });
  expect(await screen.findByText('방송 정보를 저장했습니다.')).toBeDefined();
  expect(screen.queryByText('변경됨')).toBeNull();
  await userEvent.click(screen.getByRole('button', {name: '방송 중단'}));
  const dialog = screen.getByRole('alertdialog');
  expect(command).toHaveBeenCalledTimes(1);
  await userEvent.click(within(dialog).getByRole('button', {name: '취소'}));
  expect(command).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', {name: '방송 중단'}));
  await userEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: '방송 중단',
    }),
  );
  expect(command).toHaveBeenLastCalledWith({
    kind: 'transitionBroadcast',
    broadcastId: 'broadcast',
    action: 'stop',
  });
});

it('keeps the draft after YouTube refuses a metadata save', async () => {
  const {command} = mount(CREATED, {
    ok: false,
    state: CREATED,
    reason: '이 제목은 저장할 수 없습니다.',
  });
  const title = await screen.findByRole('textbox', {name: '방송 제목'});
  fireEvent.change(title, {target: {value: '편집한 제목'}});
  await userEvent.click(screen.getByRole('button', {name: '저장'}));
  expect((await screen.findByRole('alert')).textContent).toBe(
    '이 제목은 저장할 수 없습니다.',
  );
  expect(title).toHaveProperty('value', '편집한 제목');
  expect(screen.getByText('변경됨')).toBeDefined();
  expect(command).toHaveBeenCalledTimes(1);
});

it('focuses cancellation and deletes only after the scheduled broadcast is confirmed', async () => {
  const {command} = mount(CREATED, {ok: true, state: READY});
  const menu = await screen.findByRole('button', {name: '방송 메뉴'});
  await userEvent.click(menu);
  await userEvent.click(screen.getByRole('menuitem', {name: '방송 삭제'}));
  const dialog = screen.getByRole('alertdialog');
  const cancel = within(dialog).getByRole('button', {name: '취소'});
  expect(document.activeElement).toBe(cancel);
  await userEvent.keyboard('{Escape}');
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(menu);
  await userEvent.click(screen.getByRole('menuitem', {name: '방송 삭제'}));
  await userEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: '방송 삭제',
    }),
  );
  expect(command).toHaveBeenCalledWith({
    kind: 'deleteBroadcast',
    broadcastId: 'broadcast',
  });
  expect(await screen.findByRole('button', {name: '방송 생성'})).toBeDefined();
});

it('refuses to open a delete confirmation for a live broadcast', async () => {
  const {command} = mount({...CREATED, lifecycle: 'live'});
  await userEvent.click(await screen.findByRole('button', {name: '방송 메뉴'}));
  const item = screen.getByRole('menuitem', {name: '방송 삭제'});
  expect(item.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(item);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(command).not.toHaveBeenCalled();
});

it('preserves the ended state until the operator starts a new setup', async () => {
  const {command} = mount({...CREATED, lifecycle: 'complete'});
  await screen.findByText('종료');
  expect(screen.queryByRole('button', {name: '방송 시작'})).toBeNull();
  await userEvent.click(screen.getByRole('button', {name: '방송'}));
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '새 방송 만들기'}),
  );
  expect(await screen.findByRole('button', {name: '방송 생성'})).toBeDefined();
  expect(command).toHaveBeenCalledExactlyOnceWith({kind: 'listBroadcasts'});
});

it('shows each Studio step and offers a new broadcast as soon as completion is pushed', async () => {
  const live = {...CREATED, lifecycle: 'live'} as const;
  const {subscribe} = mount({
    ...live,
    studioChat: {status: 'pending', step: 'customize'},
    studioComments: {status: 'pending', step: 'details'},
    studioReplay: {status: 'pending', step: 'verify'},
  });
  await screen.findByText('맞춤설정 열기');
  expect(screen.getByText('세부정보 열기')).toBeDefined();
  expect(screen.getByText('저장 결과 확인')).toBeDefined();
  expect(screen.queryByRole('button', {name: '방송 생성'})).toBeNull();
  const publish = subscribe.mock.calls[0]?.[0];
  if (!publish) throw new Error('Missing YouTube subscription');
  act(() => publish({...live, lifecycle: 'complete'}));
  const next = screen.getByRole('button', {name: '방송'});
  expect(next.getAttribute('aria-disabled')).not.toBe('true');
  await userEvent.click(next);
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '새 방송 만들기'}),
  );
  const create = await screen.findByRole('button', {name: '방송 생성'});
  expect(create.getAttribute('aria-disabled')).not.toBe('true');
});

it('reads choices on open, fills the selected broadcast and returns to the create form', async () => {
  const {command} = mount(READY);
  const attached: YoutubeState = {
    ...CREATED,
    description: '스튜디오 방송 설명',
    scheduledStart: '2026-12-20T10:00:00Z',
    studioChat: {status: 'on'},
    studioComments: {status: 'paused'},
    studioReplay: {status: 'off'},
  };
  command
    .mockResolvedValueOnce({
      ok: true,
      state: READY,
      broadcasts: [
        {
          id: 'broadcast',
          title: '방송 A',
          scheduledStart: '2026-12-20T10:00:00Z',
          privacy: 'unlisted',
          status: 'upcoming',
        },
      ],
    })
    .mockResolvedValueOnce({ok: true, state: attached});
  const picker = await screen.findByRole('button', {name: '방송'});
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(picker);
  const option = await screen.findByRole('menuitemradio', {name: /방송 A/});
  expect(
    within(screen.getByRole('menu', {name: '방송'})).getAllByRole(
      'menuitemradio',
    ),
  ).toEqual([
    screen.getByRole('menuitemradio', {name: '새 방송 만들기'}),
    option,
  ]);
  expect(option.textContent).toContain('일부 공개');
  expect(option.textContent).toContain('예정');
  expect(option.textContent).toContain('12월 20일');
  await userEvent.click(option);
  expect(command).toHaveBeenNthCalledWith(2, {
    kind: 'attachBroadcast',
    broadcastId: 'broadcast',
    serviceId: SERVICE_ID,
  });
  expect(await screen.findByDisplayValue('방송 A')).toBeDefined();
  expect(screen.getByDisplayValue('스튜디오 방송 설명')).toBeDefined();
  expect(screen.getByRole('group', {name: '예약 시간'}).textContent).toContain(
    '12월 20일',
  );
  expect(screen.getByText('켜짐 확인')).toBeDefined();
  expect(screen.getByText('일시중지')).toBeDefined();
  expect(screen.getByText('꺼짐 확인')).toBeDefined();
  expect(screen.getByRole('button', {name: '공개 범위'}).textContent).toBe(
    '일부 공개',
  );
  command.mockResolvedValueOnce({ok: true, state: attached, broadcasts: []});
  await userEvent.click(picker);
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '새 방송 만들기'}),
  );
  expect(await screen.findByRole('button', {name: '방송 생성'})).toBeDefined();
  expect(screen.getByDisplayValue(SERVICE.youtube?.title ?? '')).toBeDefined();
  expect(command).toHaveBeenCalledTimes(3);
});

it('leaves the create form in place if the chosen broadcast can no longer be attached', async () => {
  const {command} = mount(READY);
  command
    .mockResolvedValueOnce({
      ok: true,
      state: READY,
      broadcasts: [
        {id: 'broadcast', title: '방송 A', privacy: 'public', status: 'active'},
      ],
    })
    .mockResolvedValueOnce({
      ok: false,
      state: READY,
      reason: '방송을 불러올 수 없습니다.',
    });
  await userEvent.click(await screen.findByRole('button', {name: '방송'}));
  await userEvent.click(
    await screen.findByRole('menuitemradio', {name: /방송 A/}),
  );
  expect((await screen.findByRole('alert')).textContent).toBe(
    '방송을 불러올 수 없습니다.',
  );
  expect(screen.getByRole('button', {name: '방송 생성'})).toBeDefined();
});

it('marks the broadcast button busy until start is accepted and shows the new state', async () => {
  const {command} = mount({...CREATED, signalActive: true});
  const result = Promise.withResolvers<YoutubeReply>();
  command.mockReturnValue(result.promise);
  const start = await screen.findByRole('button', {name: '방송 시작'});
  fireEvent.click(start);
  expect(start.getAttribute('aria-busy')).toBe('true');
  expect(start.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(start);
  expect(command).toHaveBeenCalledOnce();
  await act(async () => {
    result.resolve({ok: true, state: {...CREATED, lifecycle: 'testing'}});
    await result.promise;
  });
  expect(start.hasAttribute('aria-busy')).toBe(false);
  expect(screen.getByText('테스트')).toBeDefined();
  expect(screen.getByText('방송 시작을 요청했습니다.')).toBeDefined();
});

it('restores the copy label after 1.5 seconds and shows a refused copy', async () => {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, 'writeText');
  mount(CREATED);
  const copy = await screen.findByRole('button', {name: '링크 복사'});
  vi.useFakeTimers();
  try {
    const pending = Promise.withResolvers<undefined>();
    write.mockReturnValueOnce(pending.promise);
    fireEvent.click(copy);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
    expect(copy.getAttribute('aria-label')).toBe('복사했습니다');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });
    expect(copy.getAttribute('aria-label')).toBe('복사했습니다');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(copy.getAttribute('aria-label')).toBe('링크 복사');
  } finally {
    vi.useRealTimers();
  }
  write.mockRejectedValueOnce(new Error('clipboard unavailable'));
  await user.click(copy);
  expect((await screen.findByRole('alert')).textContent).toBe(
    '클립보드에 복사할 수 없습니다.',
  );
  expect(copy.getAttribute('aria-label')).toBe('링크 복사');
});
