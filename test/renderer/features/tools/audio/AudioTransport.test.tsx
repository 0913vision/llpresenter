import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {parseMediaList} from '@core/schema/media/mediaList';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {AudioTransport} from '@renderer/features/tools/audio/AudioTransport';
import styles from '@renderer/features/tools/audio/AudioTransport.module.css';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  [400, 307, '재생'],
  [320, 307, '재생'],
  [320, 335, ''],
] as const)(
  'fits the controls at %i px with a measured minimum of %i px',
  (width, minimum, text) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        return new DOMRect(
          0,
          0,
          this.className === styles.minimum ? minimum : width,
          26,
        );
      },
    );
    render(
      <AudioTransport
        api={mockLlpApi()}
        audio={null}
        items={[]}
        selected={undefined}
        volume={50}
      />,
    );
    expect(screen.getByRole('button', {name: '재생'}).textContent).toBe(text);
    expect(screen.getByRole('slider', {name: '음량'})).toBeTruthy();
  },
);

it('hands main the selected playlist on each 재생 / 일시 정지 press, and sends transport controls', () => {
  const itemId = '00000000-0000-4000-8000-000000000001';
  const playlistId = '00000000-0000-4000-8000-000000000002';
  const {data} = expectSuccess(
    parseMediaList(
      JSON.stringify({
        format: 'llmedia',
        schemaVersion: 1,
        items: [
          {
            id: itemId,
            name: 'Track',
            kind: 'audio',
            file: 'track.wav',
            size: 1,
            duration: 120,
          },
        ],
        playlists: [],
        audioPlaylists: [
          {id: playlistId, name: 'List', loop: false, items: [itemId]},
        ],
      }),
      'media.json',
    ),
  );
  const send = vi.fn();
  const api = mockLlpApi({live: {send}});
  const playlist = data.audioPlaylists[0];
  if (!playlist) throw new Error('Missing playlist fixture');
  const {rerender} = render(
    <AudioTransport
      api={api}
      audio={null}
      items={data.items}
      selected={playlist}
      volume={100}
    />,
  );
  expect(screen.getByRole('slider', {name: '음량'})).toBeTruthy();
  expect(screen.queryByRole('slider', {name: '재생 위치'})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: '재생'}));
  const toggle = {
    type: 'audio.toggle',
    source: {kind: 'playlist', playlistId, position: 0},
  };
  expect(send).toHaveBeenLastCalledWith(toggle);
  const audio = {
    mediaId: itemId,
    playback: {
      source: {
        kind: 'playlist' as const,
        playlistId: playlist.id,
        position: 0,
      },
      trackVersion: 1,
      since: null,
      positionSeconds: 65,
    },
  };
  rerender(
    <AudioTransport
      api={api}
      audio={audio}
      items={data.items}
      selected={playlist}
      volume={50}
    />,
  );
  expect(screen.getByText('1:05 / 2:00')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name: '재생'}));
  expect(send).toHaveBeenLastCalledWith(toggle);
  fireEvent.click(screen.getByRole('button', {name: '이전'}));
  expect(send).toHaveBeenLastCalledWith({type: 'audio.previous'});
  fireEvent.click(screen.getByRole('button', {name: '다음'}));
  expect(send).toHaveBeenLastCalledWith({type: 'audio.next'});
  fireEvent.click(screen.getByRole('button', {name: '페이드 아웃'}));
  expect(send).toHaveBeenLastCalledWith({type: 'audio.fadeOut'});
  rerender(
    <AudioTransport
      api={api}
      audio={{
        ...audio,
        playback: {
          ...audio.playback,
          since: performance.timeOrigin + performance.now(),
        },
      }}
      items={data.items}
      selected={playlist}
      volume={50}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '일시 정지'}));
  expect(send).toHaveBeenLastCalledWith(toggle);
});
