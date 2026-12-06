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
  LIVE_BIBLE_ID,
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
      if (request.kind === 'saveDetails') {
        state = {
          ...state,
          details: {
            ...(state.details ?? DEFAULT_BROADCAST_DETAILS),
            ...request.details,
          },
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

it('inserts an open service section variable and previews the title from the sermon slide', async () => {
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
          translation: LIVE_BIBLE_ID,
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
        slides: [],
      },
    ],
  };
  const command = vi.fn();
  const edit = vi.fn().mockResolvedValue({
    ok: true,
    value: {id: service.id, revision: 2},
  });
  window.llp = mockLlpApi({
    youtube: {state: async () => SIGNED_OUT, command},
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
  expect(
    screen.getByRole('status', {name: '방송 제목 미리보기'}).textContent,
  ).toBe('첫 줄 둘째 줄');
  description.setSelectionRange(1, 1);
  await userEvent.click(
    screen.getByRole('button', {name: '방송 설명 변수 삽입'}),
  );
  expect(
    screen.getByRole('menuitemradio', {name: '{말씀 후.*}'}),
  ).toBeDefined();
  expect(screen.queryByRole('menuitemradio', {name: '{찬양 목록}'})).toBeNull();
  expect(
    screen.queryByRole('menuitemradio', {name: '{마지막 찬양}'}),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '{말씀 후.0}'}),
  );
  expect(description.value).toBe('[{말씀 후.0}]');
  expect(
    screen.getByRole('status', {name: '방송 설명 미리보기'}).textContent,
  ).toBe('[첫 곡]');
  await userEvent.click(screen.getByRole('button', {name: '템플릿 저장'}));
  expect(edit).toHaveBeenCalledWith({
    type: 'service.update',
    baseRevision: 1,
    service: {
      ...service,
      youtube: {...service.youtube, description: '[{말씀 후.0}]'},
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

it('loads named categories and applies every broadcast detail as it changes', async () => {
  const {command, container} = mount({
    ...SIGNED_IN,
    thumbnailName: 'previous.png',
  });
  await screen.findByText('인물 및 블로그');
  expect(command).toHaveBeenCalledWith({kind: 'listCategories'});
  await userEvent.click(screen.getByRole('button', {name: '카테고리'}));
  await userEvent.click(
    screen.getByRole('menuitemradio', {name: '엔터테인먼트'}),
  );
  expect(command).toHaveBeenLastCalledWith({
    kind: 'saveDetails',
    details: {category: '24'},
  });
  expect(await screen.findByText('엔터테인먼트')).toBeDefined();
  await userEvent.click(screen.getByRole('button', {name: '지연 시간'}));
  await userEvent.click(screen.getByRole('menuitemradio', {name: '매우 짧음'}));
  expect(command).toHaveBeenLastCalledWith({
    kind: 'saveDetails',
    details: {latency: 'ultraLow'},
  });
  for (const [name, details] of [
    ['아동용 영상인가요?', {madeForKids: true}],
    ['자동 시작 사용', {autoStart: true}],
    ['자동 중단 사용', {autoStop: true}],
    ['DVR 사용', {dvr: false}],
  ] as const) {
    await userEvent.click(screen.getByRole('checkbox', {name}));
    expect(command).toHaveBeenLastCalledWith({kind: 'saveDetails', details});
  }
  expect(
    within(screen.getByRole('group', {name: '방송 설정'})).queryByRole(
      'button',
      {name: '저장'},
    ),
  ).toBeNull();
  const fileInput =
    container.querySelector<HTMLInputElement>('input[type=file]');
  if (!fileInput) throw new Error('Expected thumbnail file input');
  fireEvent.change(fileInput, {
    target: {files: [new File(['invalid'], 'bad.gif', {type: 'image/gif'})]},
  });
  expect(screen.getByRole('alert').textContent).toContain('PNG');
  expect(
    command.mock.calls.some(([request]) => request.kind === 'saveThumbnail'),
  ).toBe(false);
  await act(async () => {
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
  });
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      kind: 'saveThumbnail',
      thumbnail: {name: 'image.png', mime: 'image/png', data: 'iVBORw0KGgo='},
    }),
  );
  await userEvent.click(screen.getByRole('button', {name: '삭제'}));
  expect(command).toHaveBeenCalledWith({
    kind: 'saveThumbnail',
    thumbnail: null,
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
    expect(command).toHaveBeenCalledWith({
      kind: 'saveDetails',
      details: {autoStart: true},
    });
  },
);
