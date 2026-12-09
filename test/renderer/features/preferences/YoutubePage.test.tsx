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
import {
  createServiceId,
  createServiceItemId,
  createSlideId,
  createSongId,
  createThemeId,
  DEFAULT_BIBLE_ID,
} from '@core/schema/common/ids';
import type {Service} from '@core/schema/services/service';
import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {YoutubePage} from '@renderer/features/preferences/pages/YoutubePage';

const SIGNED_OUT: YoutubeState = {
  signedIn: false,
  streams: [],
  health: 'noData',
};
const SIGNED_IN: YoutubeState = {
  ...SIGNED_OUT,
  signedIn: true,
  clientId: 'saved-client',
  channel: 'Channel A',
  streams: [{id: 'stream', title: 'Studio A'}],
};
const CATEGORIES = [
  {id: '22', title: '인물 및 블로그'},
  {id: '24', title: '엔터테인먼트'},
];

function mount(
  initialState: YoutubeState,
  catalog: typeof CATEGORIES | null = CATEGORIES,
) {
  let state = initialState;
  const command = vi
    .fn<(request: YoutubeCommand) => Promise<YoutubeReply>>()
    .mockImplementation(async request => {
      if (request.kind === 'signIn') state = SIGNED_IN;
      if (request.kind === 'signOut') state = SIGNED_OUT;
      if (request.kind === 'pickStream') {
        state = {...state, streamId: request.streamId};
      }
      if (request.kind === 'listCategories') {
        return catalog
          ? {ok: true, state: {...state, categories: catalog}}
          : {ok: false, state};
      }
      if (request.kind === 'saveBroadcastOptions') {
        state = {
          ...state,
          details: {
            ...(state.details ?? DEFAULT_BROADCAST_DETAILS),
            ...request.details,
          },
          ...(request.thumbnail === undefined
            ? {}
            : {thumbnailName: request.thumbnail?.name}),
        };
      }
      return {ok: true, state};
    });
  window.llp = mockLlpApi({
    youtube: {state: async () => state, command},
  });
  const view = render(<YoutubePage />);
  return {command, ...view};
}

afterEach(() => {
  cleanup();
  delete window.llp;
});

it.each([
  {studioAccount: 'signed-out', status: '로그인 필요', disabled: false},
  {studioAccount: 'unknown', status: '로그인 여부 미확인', disabled: false},
  {studioAccount: 'signing-in', status: '로그인 창 열림', disabled: true},
] satisfies ReadonlyArray<{
  studioAccount: YoutubeState['studioAccount'];
  status: string;
  disabled: boolean;
}>)(
  'offers Studio sign-in when $studioAccount',
  async ({studioAccount, status, disabled}) => {
    const {command} = mount({...SIGNED_OUT, studioAccount});
    await screen.findByText(status);
    const button = screen.getByRole('button', {name: '스튜디오 로그인'});
    expect(button.getAttribute('aria-disabled')).toBe(disabled ? 'true' : null);
    await userEvent.click(button);
    if (disabled) {
      expect(command).not.toHaveBeenCalled();
    } else {
      expect(command).toHaveBeenCalledExactlyOnceWith({kind: 'signInStudio'});
    }
  },
);

it('signs out of Studio and offers sign-in again', async () => {
  const {command} = mount({...SIGNED_OUT, studioAccount: 'signed-in'});
  await screen.findByText('로그인됨');
  command.mockResolvedValueOnce({
    ok: true,
    state: {...SIGNED_OUT, studioAccount: 'signed-out'},
  });
  await userEvent.click(screen.getByRole('button', {name: '로그아웃'}));
  expect(command).toHaveBeenCalledExactlyOnceWith({kind: 'signOutStudio'});
  await screen.findByText('로그인 필요');
  expect(screen.getByRole('button', {name: '스튜디오 로그인'})).toBeDefined();
});

it('opens template help from Preferences and saves a typed variable', async () => {
  const first = 'f144baf0-9751-4d7d-a743-4ab5d4d437a1';
  const second = 'f144baf0-9751-4d7d-a743-4ab5d4d437a2';
  const third = 'f144baf0-9751-4d7d-a743-4ab5d4d437a3';
  const service: Service = {
    format: 'llservice',
    schemaVersion: 1,
    id: createServiceId(first),
    name: '예배 A',
    youtube: {title: '{설교 제목}', description: '[]', privacy: 'private'},
    order: [
      {id: createServiceItemId(first), kind: 'header', name: '말씀 후'},
      {
        id: createServiceItemId(second),
        kind: 'sermon',
        name: '저장된 제목',
        passage: {
          translation: DEFAULT_BIBLE_ID,
          ref: '요한복음 3:16',
          verseNumbers: false,
          translationName: false,
        },
        slides: [
          {
            id: createSlideId(first),
            theme: createThemeId(first),
            texts: {제목: '첫 줄\n  둘째 줄'},
          },
        ],
      },
      {
        id: createServiceItemId(third),
        kind: 'song',
        name: '첫 곡',
        song: createSongId(first),
        slides: [
          {
            id: createSlideId(third),
            theme: createThemeId(first),
            texts: {},
            hymn: {hymnal: 'new', number: 10},
          },
        ],
      },
    ],
  };
  const command = vi.fn();
  const openTemplateHelp = vi.fn();
  const edit = vi.fn().mockResolvedValue({
    ok: true,
    value: {id: service.id, revision: 2},
  });
  window.llp = mockLlpApi({
    youtube: {state: async () => SIGNED_OUT, command, openTemplateHelp},
    service: {
      get: async () => ({
        id: service.id,
        name: service.name,
        revision: 1,
        readOnly: false,
        rows: [],
        tiles: {},
      }),
    },
    services: {
      get: async () => ({service, revision: 1, access: 'editable'}),
    },
    content: {edit},
  });
  render(<YoutubePage />);

  const description = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: '방송 설명',
  });
  const template = screen.getByRole('group', {name: '방송 템플릿'});
  expect(within(template).getAllByText('미리보기')).toHaveLength(3);
  for (const name of ['방송 제목', '방송 설명', '카톡 문구']) {
    const field = within(template).getByRole('textbox', {name});
    const preview = within(template).getByRole('status', {
      name: `${name} 미리보기`,
    });
    expect(preview.tagName).toBe('OUTPUT');
    expect(preview.getAttribute('for')).toBe(field.id);
    const helpName = `${name} 템플릿 도움말`;
    const help = within(template).getByRole('button', {name: helpName});
    await userEvent.click(help);
    expect(screen.queryByRole('dialog', {name: helpName})).toBeNull();
  }
  expect(
    screen.getByRole('status', {name: '방송 제목 미리보기'}).textContent,
  ).toBe('첫 줄 둘째 줄');
  expect(
    screen.getByRole('status', {name: '카톡 문구 미리보기'}).textContent,
  ).toBe('');
  expect(openTemplateHelp.mock.calls).toEqual([[], [], []]);
  const variable = '{말씀 후.설교.1}';
  expect(description.value).toBe('[]');
  fireEvent.change(description, {target: {value: `[${variable}]`}});
  expect(
    screen.getByRole('status', {name: '방송 설명 미리보기'}).textContent,
  ).toBe('[첫 줄 둘째 줄]');
  await userEvent.click(within(template).getByRole('button', {name: '저장'}));
  expect(edit).toHaveBeenCalledWith({
    type: 'service.update',
    baseRevision: 1,
    service: {
      ...service,
      youtube: {...service.youtube, description: '[{말씀 후.설교.1}]'},
    },
  });
  expect(command).not.toHaveBeenCalled();
});

it('shows credentials only before sign-in and loads streams after sign-in', async () => {
  const {command} = mount(SIGNED_OUT);
  const id = screen.getByRole<HTMLInputElement>('textbox', {
    name: '클라이언트 ID',
  });
  const secret =
    screen.getByLabelText<HTMLInputElement>('클라이언트 보안 비밀번호');
  expect(secret.type).toBe('password');
  fireEvent.change(id, {target: {value: 'entered-client'}});
  fireEvent.change(secret, {target: {value: 'typed-secret'}});
  await userEvent.click(screen.getByRole('button', {name: '로그인'}));
  await screen.findByText('Channel A');
  expect(command).toHaveBeenCalledWith({
    kind: 'signIn',
    clientId: 'entered-client',
    clientSecret: 'typed-secret',
  });
  expect(screen.queryByLabelText('클라이언트 ID')).toBeNull();
  expect(screen.queryByLabelText('클라이언트 보안 비밀번호')).toBeNull();
  expect(screen.queryByText('saved-client')).toBeNull();
  expect(screen.getAllByText('Google 계정')).toHaveLength(1);
  expect(command).toHaveBeenCalledWith({kind: 'listStreams'});
  await userEvent.click(screen.getByRole('button', {name: '스트림'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: 'Studio A'}));
  expect(command).toHaveBeenCalledWith({
    kind: 'pickStream',
    streamId: 'stream',
  });
  await waitFor(() =>
    expect(screen.getByRole('button', {name: '스트림'}).textContent).toBe(
      'Studio A',
    ),
  );
  await userEvent.click(screen.getByRole('button', {name: '로그아웃'}));
  expect(command).toHaveBeenCalledWith({kind: 'signOut'});
  expect(await screen.findByRole('button', {name: '로그인'})).toBeDefined();
  expect(
    screen.getByLabelText<HTMLInputElement>('클라이언트 보안 비밀번호').value,
  ).toBe('');
});

it.each([undefined, 'Saved stream'])(
  'loads streams on mount and shows only the optional saved label while loading',
  async streamName => {
    const {command, container} = mount(
      {
        ...SIGNED_IN,
        streams: [],
        streamId: 'unlisted-stream-id',
        streamName,
      },
      null,
    );
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({kind: 'listStreams'}),
    );
    expect(screen.getByRole('button', {name: '스트림'}).textContent).toBe(
      streamName ?? '',
    );
    expect(screen.getByRole('button', {name: '카테고리'}).textContent).toBe('');
    expect(container.textContent).not.toContain('unlisted-stream-id');
  },
);

it('requests fresh streams when the refresh button is pressed', async () => {
  const {command} = mount(SIGNED_IN, null);
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith({kind: 'listStreams'}),
  );
  await userEvent.click(screen.getByRole('button', {name: '새로 고침'}));
  expect(command).toHaveBeenCalledWith({kind: 'listStreams', refresh: true});
});

it.each([{...SIGNED_OUT, streamId: 'stream'}, SIGNED_IN])(
  'disables the copy buttons when there is no signed-in stream selection',
  async state => {
    const {command} = mount(state, null);
    await act(async () => {});
    for (const name of ['키 복사', '서버 주소 복사']) {
      const button = screen.getByRole('button', {name});
      expect(button.getAttribute('aria-disabled')).toBe('true');
      await userEvent.click(button);
    }
    expect(
      command.mock.calls.some(([request]) => request.kind === 'copyStream'),
    ).toBe(false);
  },
);

it.each([
  {name: '키 복사', field: 'key'},
  {name: '서버 주소 복사', field: 'server'},
])(
  'reports success after pressing $name with a stream selected',
  async ({name, field}) => {
    const {command} = mount({...SIGNED_IN, streamId: 'stream'}, null);
    await screen.findByText('Channel A');
    await waitFor(() =>
      expect(
        screen.getByRole('button', {name}).getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    await userEvent.click(screen.getByRole('button', {name}));
    expect(command).toHaveBeenCalledWith({kind: 'copyStream', field});
    expect(await screen.findByText('복사했습니다.')).toBeDefined();
  },
);

it('saves the edited broadcast settings and thumbnail together for the named broadcast', async () => {
  const {command, container} = mount({
    ...SIGNED_IN,
    broadcastId: 'broadcast',
    lifecycle: 'ready',
    title: '방송 A',
    thumbnailName: 'previous.png',
  });
  await screen.findByText('‘방송 A’ 및 새 방송 기본값');
  await screen.findByText('인물 및 블로그');
  expect(command).toHaveBeenCalledWith({kind: 'listCategories'});
  const settings = within(screen.getByRole('group', {name: '방송 설정'}));
  const save = settings.getByRole('button', {name: '저장'});
  expect(save.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(settings.getByRole('checkbox', {name: 'DVR 사용'}));
  expect(settings.getByText('변경됨')).toBeDefined();
  await userEvent.click(settings.getByRole('button', {name: '되돌리기'}));
  expect(settings.queryByText('변경됨')).toBeNull();
  expect(
    settings
      .getByRole('checkbox', {name: 'DVR 사용'})
      .getAttribute('aria-checked'),
  ).toBe('true');

  await userEvent.click(screen.getByRole('button', {name: '카테고리'}));
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '엔터테인먼트'}),
  );
  await userEvent.click(settings.getByRole('button', {name: '지연 시간'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: '매우 짧음'}));
  await userEvent.click(settings.getByRole('checkbox', {name: 'DVR 사용'}));

  const fileInput =
    container.querySelector<HTMLInputElement>('input[type=file]');
  if (!fileInput) throw new Error('Expected thumbnail file input');
  fireEvent.change(fileInput, {
    target: {files: [new File(['invalid'], 'bad.gif', {type: 'image/gif'})]},
  });
  expect(settings.getByRole('alert').textContent).toContain('PNG');
  expect(settings.getByText('previous.png')).toBeDefined();
  fireEvent.change(fileInput, {
    target: {
      files: [
        new File(
          [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
          'image.png',
          {type: 'image/png'},
        ),
      ],
    },
  });
  expect(settings.getByText('image.png')).toBeDefined();
  expect(settings.getAllByText('변경됨')).toHaveLength(4);
  expect(
    command.mock.calls.some(
      ([request]) => request.kind === 'saveBroadcastOptions',
    ),
  ).toBe(false);

  await userEvent.click(save);
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      kind: 'saveBroadcastOptions',
      broadcastId: 'broadcast',
      details: {category: '24', latency: 'ultraLow', dvr: false},
      thumbnail: {name: 'image.png', mime: 'image/png', data: 'iVBORw0KGgo='},
    }),
  );
  expect(await settings.findByText('저장했습니다.')).toBeDefined();
  expect(settings.queryByText('변경됨')).toBeNull();
});

it('marks and reverts comments, replay and license edits, then saves them for the current broadcast', async () => {
  const {command} = mount(
    {...SIGNED_IN, broadcastId: 'broadcast', title: '방송 A'},
    null,
  );
  await screen.findByText('‘방송 A’ 및 새 방송 기본값');
  const settings = within(screen.getByRole('group', {name: '방송 설정'}));
  const comments = settings.getByRole('button', {name: '댓글'});
  const replay = settings.getByRole('checkbox', {
    name: '라이브 스트림 종료 후 다시보기 일부 공개',
  });
  const license = settings.getByRole('button', {name: '라이선스'});
  const save = settings.getByRole('button', {name: '저장'});
  const user = userEvent.setup();
  const edit = async () => {
    await user.click(comments);
    await user.click(screen.getByRole('menuitemradio', {name: '꺼짐'}));
    await user.click(replay);
    await user.click(license);
    await user.click(
      screen.getByRole('menuitemradio', {
        name: '크리에이티브 커먼즈 - 저작자 표시',
      }),
    );
  };
  expect(comments.textContent).toContain('켜짐');
  expect(replay.getAttribute('aria-checked')).toBe('false');
  expect(license.textContent).toContain('표준 YouTube 라이선스');
  await edit();
  expect(settings.getAllByText('변경됨')).toHaveLength(3);
  expect(replay.getAttribute('aria-checked')).toBe('true');
  await user.click(settings.getByRole('button', {name: '되돌리기'}));
  expect(settings.queryByText('변경됨')).toBeNull();
  expect(comments.textContent).toContain('켜짐');
  expect(replay.getAttribute('aria-checked')).toBe('false');
  expect(license.textContent).toContain('표준 YouTube 라이선스');
  await edit();
  await user.click(save);
  expect(command).toHaveBeenCalledWith({
    kind: 'saveBroadcastOptions',
    broadcastId: 'broadcast',
    details: {comments: false, unlistReplay: true, license: 'creativeCommon'},
  });
  expect(await settings.findByText('저장했습니다.')).toBeDefined();
});

it('keeps refused options editable after a partial save', async () => {
  const {command} = mount(
    {
      ...SIGNED_IN,
      broadcastId: 'broadcast',
      lifecycle: 'ready',
      title: '방송 A',
    },
    null,
  );
  await screen.findByText('‘방송 A’ 및 새 방송 기본값');
  const settings = within(screen.getByRole('group', {name: '방송 설정'}));
  await userEvent.click(settings.getByRole('checkbox', {name: 'DVR 사용'}));
  await userEvent.click(
    settings.getByRole('checkbox', {name: '아동용 영상인가요?'}),
  );
  command.mockResolvedValueOnce({
    ok: false,
    reason: '일부 설정을 저장했습니다. 아동용 영상 변경이 거부되었습니다.',
    state: {
      ...SIGNED_IN,
      broadcastId: 'broadcast',
      lifecycle: 'ready',
      title: '방송 A',
      details: {...DEFAULT_BROADCAST_DETAILS, dvr: false},
    },
  });
  const save = settings.getByRole('button', {name: '저장'});
  await userEvent.click(save);
  expect((await settings.findByRole('alert')).textContent).toContain(
    '거부되었습니다.',
  );
  expect(settings.getAllByText('변경됨')).toHaveLength(1);
  await userEvent.click(save);
  expect(command).toHaveBeenLastCalledWith({
    kind: 'saveBroadcastOptions',
    broadcastId: 'broadcast',
    details: {madeForKids: true},
  });
});

it.each([
  {
    state: {...SIGNED_OUT, categoryName: '보관한 이름'},
    display: '보관한 이름',
    request: false,
  },
  {state: SIGNED_OUT, display: '', request: false},
  {
    state: {...SIGNED_IN, categoryName: '보관한 이름'},
    display: '보관한 이름',
    request: true,
  },
])(
  'disables category selection when signed out or offline',
  async ({state, display, request}) => {
    const {command} = mount(state, null);
    if (display) await screen.findByText(display);
    const category = screen.getByRole('button', {name: '카테고리'});
    expect(category.textContent).toBe(display);
    expect(category.getAttribute('aria-disabled')).toBe('true');
    if (request) {
      await waitFor(() =>
        expect(command).toHaveBeenCalledWith({kind: 'listCategories'}),
      );
    } else expect(command).not.toHaveBeenCalled();
    await userEvent.click(category);
    expect(screen.queryByRole('menu', {name: '카테고리'})).toBeNull();
    await userEvent.click(
      screen.getByRole('checkbox', {name: '자동 시작 사용'}),
    );
    await userEvent.click(screen.getByRole('button', {name: '저장'}));
    expect(command).toHaveBeenCalledWith({
      kind: 'saveBroadcastOptions',
      broadcastId: null,
      details: {autoStart: true},
    });
  },
);
