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
import {useAudioSelection} from '@renderer/features/tools/audio/useAudioSelection';
import {emptyLiveState} from '@core/schema/live/live';
import {
  parseMediaDocument,
  type MediaDocument,
} from '@core/schema/media/mediaEdit';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {useLive} from '@renderer/session/live';
import {AudioTab} from '@renderer/features/tools/audio/AudioTab';

afterEach(() => {
  useAudioSelection.setState({chosen: undefined});
  cleanup();
  delete window.llp;
  useLive.setState({state: null});
});
const track = '00000000-0000-4000-8000-000000000001';
const first = '00000000-0000-4000-8000-000000000002';
const second = '00000000-0000-4000-8000-000000000003';
const other = '00000000-0000-4000-8000-000000000004';
function fixture(missing: boolean | readonly string[] = false) {
  const parsed = parseMediaDocument({
    name: 'media',
    revision: 1,
    access: 'editable',
    value: {
      format: 'llmedia',
      schemaVersion: 1,
      items: [
        {
          id: track,
          name: 'Track',
          kind: 'audio',
          file: 'track.wav',
          size: 1,
          duration: 65,
        },
        {id: other, name: 'Other', kind: 'audio', file: 'other.wav', size: 1},
      ],
      playlists: [],
      audioPlaylists: [
        {id: first, name: 'First', loop: false, items: [track, other]},
        {id: second, name: 'Second', loop: true, items: [track]},
      ],
    },
  });
  if (!parsed.ok) throw new Error('Invalid fixture');
  let push: (document: MediaDocument) => void = () => undefined;
  const stop = vi.fn();
  const send = vi.fn();
  const edit = vi
    .fn()
    .mockResolvedValue({ok: true, value: {id: first, revision: 2}});
  const api = mockLlpApi({
    media: {
      get: async () => parsed.value,
      edit,
      subscribe: listener => {
        push = listener;
        return stop;
      },
      missing: async () =>
        missing === true
          ? parsed.value.value.items.map(item => item.id)
          : parsed.value.value.items
              .map(item => item.id)
              .filter(id => missing !== false && missing.includes(id)),
    },
    live: {send},
  });
  window.llp = api;
  useLive.setState({state: emptyLiveState()});
  return {
    send,
    edit,
    stop,
    push: (next: MediaDocument) => push(next),
    doc: parsed.value,
  };
}

it.each([
  ['empty', 'Enter'],
  ['populated', 'Enter'],
  ['populated', 'Escape'],
] as const)(
  'returns focus to the show after naming a playlist in the %s audio tab with %s',
  async (state, key) => {
    const f = fixture();
    const id = '00000000-0000-4000-8000-000000000005';
    const existing = state === 'empty' ? [] : f.doc.value.audioPlaylists;
    const next = parseMediaDocument({
      ...f.doc,
      revision: 3,
      value: {
        ...f.doc.value,
        audioPlaylists: [
          ...existing,
          {id, name: 'New', loop: false, items: []},
        ],
      },
    });
    if (!next.ok) throw new Error('Invalid playlist');
    render(
      <>
        <div role="listbox" aria-label="예배 순서">
          <div role="option" aria-selected="true" tabIndex={-1}>
            Selected
          </div>
        </div>
        <button>Slide</button>
        <AudioTab />
      </>,
    );
    await screen.findByText('First');
    if (state === 'empty') {
      act(() =>
        f.push({
          ...f.doc,
          revision: 2,
          value: {...f.doc.value, audioPlaylists: []},
        }),
      );
      expect(screen.getByText('오디오 재생목록 없음')).toBeDefined();
    }
    f.edit.mockImplementationOnce(async () => {
      if (state === 'populated') f.push(next.value);
      return {ok: true, value: {id, revision: 3}};
    });
    const add = screen.getByRole('button', {name: '새 재생목록'});
    const slide = screen.getByRole('button', {name: 'Slide'});
    if (state === 'empty') {
      await userEvent.click(add);
    } else {
      slide.focus();
      fireEvent.click(add);
    }
    expect(f.edit).toHaveBeenCalledWith({
      type: 'media.playlist.create',
      kind: 'audio',
    });
    if (state === 'empty') act(() => f.push(next.value));
    const field = await screen.findByRole('textbox', {name: 'New 이름'});
    expect(screen.getByText('곡 없음')).toBeDefined();
    expect(screen.queryByText('오디오 재생목록 없음')).toBeNull();
    expect(document.activeElement).toBe(field);
    await userEvent.clear(field);
    f.edit.mockImplementationOnce(async () => {
      f.push({
        ...next.value,
        revision: 4,
        value: {
          ...next.value.value,
          audioPlaylists: next.value.value.audioPlaylists.map(playlist =>
            playlist.id === id ? {...playlist, name: 'Music'} : playlist,
          ),
        },
      });
      return {ok: true, value: {id, revision: 4}};
    });
    await userEvent.type(field, `Music{${key}}`);
    const selector = await screen.findByRole('button', {
      name: '오디오 재생목록',
    });
    expect(document.activeElement).toBe(
      state === 'empty'
        ? screen.getByRole('option', {name: 'Selected'})
        : slide,
    );
    expect(useAudioSelection.getState().chosen).toBe(id);
    if (key === 'Escape') {
      expect(selector.textContent).toBe('New');
      expect(f.edit).toHaveBeenCalledOnce();
      return;
    }
    expect(selector.textContent).toBe('Music');
    await waitFor(() =>
      expect(f.edit).toHaveBeenLastCalledWith({
        type: 'media.playlist.update',
        baseRevision: 3,
        playlist: {
          kind: 'audio',
          value: {id, name: 'Music', loop: false, items: []},
        },
      }),
    );
  },
);

it('keeps the current playlist when creation is refused and disables adding for read-only media', async () => {
  const f = fixture();
  const onProblem = vi.fn();
  render(<AudioTab onProblem={onProblem} />);
  await screen.findByText('First');
  const add = screen.getByRole('button', {name: '새 재생목록'});
  f.edit.mockResolvedValueOnce({
    ok: false,
    error: {reason: 'invalid', message: 'Refused'},
  });
  await userEvent.click(add);
  await waitFor(() =>
    expect(onProblem).toHaveBeenCalledWith(
      expect.objectContaining({key: 'media-view:playlist'}),
    ),
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByText('First')).toBeDefined();
  act(() => f.push({...f.doc, revision: 2, access: 'readOnly'}));
  fireEvent.click(add);
  expect(f.edit).toHaveBeenCalledOnce();
});

it('selects a playlist, plays the chosen occurrence and saves repeat', async () => {
  const f = fixture();
  const {unmount} = render(<AudioTab />);
  const select = await screen.findByRole('button', {name: '오디오 재생목록'});
  await waitFor(() => expect(select.textContent).toBe('First'));
  const list = screen.getByRole('list', {name: '오디오 트랙 목록'});
  const tracks = within(list).getAllByRole('button');
  const secondTrack = tracks[1];
  if (!secondTrack) throw new Error('Missing second track');
  fireEvent.click(secondTrack);
  expect(f.send).toHaveBeenLastCalledWith({
    type: 'audio.play',
    source: {kind: 'playlist', playlistId: first, position: 1},
  });
  expect(
    screen.getByRole('checkbox', {name: '반복'}).getAttribute('aria-checked'),
  ).toBe('false');
  await userEvent.click(screen.getByText('반복'));
  await waitFor(() => expect(f.edit).toHaveBeenCalledOnce());
  expect(f.edit).toHaveBeenCalledWith({
    type: 'media.playlist.update',
    baseRevision: 1,
    playlist: {
      kind: 'audio',
      value: {...f.doc.value.audioPlaylists[0], loop: true},
    },
  });
  await userEvent.click(select);
  await userEvent.click(screen.getByRole('menuitemradio', {name: 'Second'}));
  expect(select.textContent).toBe('Second');
  expect(
    screen.getByRole('checkbox', {name: '반복'}).getAttribute('aria-checked'),
  ).toBe('true');
  unmount();
  expect(f.stop).toHaveBeenCalledOnce();
});

it('does not start a missing file from the row or transport', async () => {
  const f = fixture(true);
  render(<AudioTab />);
  const list = await screen.findByRole('list', {name: '오디오 트랙 목록'});
  await waitFor(() =>
    expect(
      within(list)
        .getAllByRole('button')
        .every(
          button => button instanceof HTMLButtonElement && button.disabled,
        ),
    ).toBe(true),
  );
  const play = screen.getByRole('button', {name: '재생'});
  expect(play.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(play);
  expect(f.send).not.toHaveBeenCalled();
});

it('starts a playlist whose first file is missing, for main to skip to a track that can play', async () => {
  const f = fixture([track]);
  render(<AudioTab />);
  const list = await screen.findByRole('list', {name: '오디오 트랙 목록'});
  await waitFor(() =>
    expect(
      within(list)
        .getAllByRole('button')
        .map(button => button instanceof HTMLButtonElement && button.disabled),
    ).toEqual([true, false]),
  );
  const play = screen.getByRole('button', {name: '재생'});
  expect(play.getAttribute('aria-disabled')).not.toBe('true');
  fireEvent.click(play);
  expect(f.send).toHaveBeenLastCalledWith({
    type: 'audio.toggle',
    source: {kind: 'playlist', playlistId: first, position: 0},
  });
});

it('updates and clears a deleted selection without retaining old tracks', async () => {
  const f = fixture();
  render(<AudioTab />);
  await screen.findByRole('list', {name: '오디오 트랙 목록'});
  act(() =>
    f.push({
      ...f.doc,
      revision: 2,
      value: {...f.doc.value, audioPlaylists: []},
    }),
  );
  expect(screen.queryByRole('list', {name: '오디오 트랙 목록'})).toBeNull();
  expect(screen.getByText('오디오 재생목록 없음')).toBeDefined();
});
