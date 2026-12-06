import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {YoutubeOptionsDraft} from '@renderer/features/preferences/pages/YoutubeOptionsDraft';

const STATE: YoutubeState = {
  signedIn: true,
  streams: [],
  health: 'noData',
  broadcastId: 'sample',
  lifecycle: 'ready',
  title: '방송 A',
  details: DEFAULT_BROADCAST_DETAILS,
};

afterEach(cleanup);

it('shows the current broadcast and saves preference edits in a batch', () => {
  render(<YoutubeOptionsDraft mode="a" state={STATE} disabled={false} />);
  const options = screen.getByRole('group', {name: '방송 설정'});
  expect(within(options).getByText('‘방송 A’ 및 새 방송 기본값')).toBeTruthy();
  const dvr = within(options).getByRole('switch', {name: 'DVR 사용'});
  fireEvent.click(dvr);
  fireEvent.blur(dvr);
  expect(within(options).getByText('변경됨')).toBeTruthy();
  fireEvent.click(within(options).getByRole('button', {name: '저장'}));
  expect(within(options).getByText('저장했습니다.')).toBeTruthy();
  expect(within(options).queryByText('변경됨')).toBeNull();
});

it('reports an unavailable current broadcast change and acknowledges a valid field on blur', () => {
  render(
    <YoutubeOptionsDraft
      mode="b"
      state={{...STATE, lifecycle: 'live'}}
      disabled={false}
    />,
  );
  const autoStart = screen.getByRole('switch', {name: '자동 시작 사용'});
  fireEvent.click(autoStart);
  fireEvent.blur(autoStart);
  expect(screen.getByRole('alert').textContent).toBe(
    '현재 방송 상태에서는 이 설정을 변경할 수 없습니다.',
  );
  expect(screen.queryByText('저장됨')).toBeNull();

  const dvr = screen.getByRole('switch', {name: 'DVR 사용'});
  fireEvent.click(dvr);
  fireEvent.blur(dvr);
  expect(screen.getByText('저장됨')).toBeTruthy();
});
