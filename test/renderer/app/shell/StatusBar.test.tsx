import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {readFileSync} from 'node:fs';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {OutputStatuses} from '@core/schema/live/outputStatus';
import {StatusBar} from '@renderer/app/shell/StatusBar';
import {runningWork} from '@renderer/platform/runningWork';

const fixture = vi.hoisted((): {statuses: OutputStatuses} => ({statuses: {}}));
const identity = vi.hoisted(() => ({unavailable: false}));
vi.mock('@renderer/features/screens/useMonitors', () => ({
  useMonitors: () => [{identityUnavailable: identity.unavailable}],
}));
vi.mock('@renderer/features/screens/useOutputStatuses', () => ({
  useOutputStatuses: () => fixture.statuses,
}));
vi.mock('@renderer/platform/screens/ScreenSummaries', () => ({
  useScreenSummaries: () => [
    {id: 'stage', statusLabel: '무대 화면'},
    {id: 'stream', statusLabel: '방송 자막'},
  ],
}));
afterEach(() => {
  cleanup();
  fixture.statuses = {};
  identity.unavailable = false;
});

describe('StatusBar', () => {
  it('reports whether the active NDI path uses hardware acceleration', () => {
    fixture.statuses = {
      stream: {
        placement: 'ndi',
        renderer: 'running',
        fps: 30,
        fpsLow: false,
        ndiAcceleration: 'hardware',
      },
    };
    const view = render(<StatusBar />);
    expect(
      Array.from(screen.getByRole('status').children, item => item.textContent),
    ).toEqual(['방송 자막 NDI 30fps', '하드웨어 가속']);
    fixture.statuses = {
      stream: {
        ...fixture.statuses['stream'],
        placement: 'ndi',
        renderer: 'running',
        fps: 30,
        fpsLow: false,
        ndiAcceleration: 'bitmap',
        ndiAccelerationReason: 'no-texture',
      },
    };
    view.rerender(<StatusBar />);
    expect(
      Array.from(screen.getByRole('status').children, item => item.textContent),
    ).toEqual(['방송 자막 NDI 30fps', '하드웨어 가속을 사용할 수 없습니다.']);
  });
  it('clears the quiet monitor notice when a retry supplies identity', () => {
    identity.unavailable = true;
    const {rerender} = render(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe(
      '모니터 정보를 확인하지 못했습니다.',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe(
      '모니터 정보를 확인하지 못했습니다.',
    );
    identity.unavailable = false;
    rerender(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('shows the window fallback while control occupies the target monitor', () => {
    fixture.statuses = {
      stage: {
        placement: 'window',
        controlConflict: true,
        monitor: 1,
        renderer: 'running',
        fps: null,
        fpsLow: false,
      },
    };
    render(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe(
      '무대 화면: 모니터 1에 컨트롤 창이 있어 창으로 표시 중',
    );
  });
  it('keeps a fixed empty status region in normal operation', () => {
    fixture.statuses = {
      stage: {
        placement: 'fullscreen',
        renderer: 'running',
        fps: 60,
        fpsLow: false,
      },
    };
    const {container} = render(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(container.querySelectorAll('svg, [aria-hidden]')).toHaveLength(0);
    expect(
      readFileSync('src/renderer/src/app/shell/StatusBar.module.css', 'utf8'),
    ).toMatch(/height:\s*var\(--size-statusbar\)/);
  });
  it('shows current output problems and clears them on recovery', () => {
    fixture.statuses = {
      stage: {
        placement: 'monitorMissing',
        renderer: 'running',
        fps: 60,
        fpsLow: false,
      },
      stream: {placement: 'window', renderer: 'running', fps: 41, fpsLow: true},
    };
    const view = render(<StatusBar />);
    expect(screen.getByRole('status').textContent).toContain(
      '무대 화면 창으로 표시 중',
    );
    expect(screen.getByRole('status').textContent).toContain(
      '방송 자막 프레임 속도가 낮습니다 (41fps).',
    );
    fixture.statuses = {};
    view.rerender(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('shows standby while the recovery decision is pending', () => {
    const view = render(<StatusBar standby />);
    expect(screen.getByRole('status').textContent).toBe('대기');
    view.rerender(<StatusBar standby={false} />);
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('shows saving and failure messages while those states last', () => {
    const view = render(<StatusBar saveState="saving" />);
    expect(screen.getByText('저장을 시도하는 중')).toBeDefined();
    view.rerender(<StatusBar saveState="failed" />);
    expect(screen.queryByText('저장을 시도하는 중')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      '변경 내용을 저장하지 못했습니다.',
    );
    view.rerender(<StatusBar />);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('announces a failed save as an alert and keeps the rest polite', () => {
    const view = render(<StatusBar saveState="saving" />);
    expect(screen.queryByRole('alert')).toBeNull();
    view.rerender(<StatusBar saveState="failed" />);
    expect(screen.getByRole('alert').textContent).toBe(
      '변경 내용을 저장하지 못했습니다.',
    );
  });

  it('keeps every long message in the scrollable direction', () => {
    fixture.statuses = {
      stage: {
        placement: 'monitorMissing',
        renderer: 'limited',
        fps: 41,
        fpsLow: true,
      },
      stream: {
        placement: 'monitorMissing',
        renderer: 'limited',
        fps: 40,
        fpsLow: true,
      },
    };
    render(<StatusBar standby saveState="failed" />);
    expect(screen.getByRole('status').querySelectorAll('span')).toHaveLength(8);
    const css = readFileSync(
      'src/renderer/src/app/shell/StatusBar.module.css',
      'utf8',
    );
    expect(css).not.toMatch(/justify-content:\s*flex-end/);
    expect(css).toMatch(/\.messages\s*\{[^}]*margin-inline-start:\s*auto/);
    expect(css).toMatch(
      /\.entries > \*,\s*\.messages > span\s*\{\s*flex:\s*none;\s*white-space:\s*nowrap/,
    );
    expect(css).toMatch(/overflow-x:\s*auto/);
    expect(css).toMatch(
      /\.entries::-webkit-scrollbar\s*\{\s*height:\s*var\(--size-scrollbar-thumb\)/,
    );
    const tokens = readFileSync('src/renderer/src/styles/tokens.css', 'utf8');
    expect(tokens).toMatch(/--size-scrollbar-thumb:\s*6px/);
    expect(tokens).toMatch(/--size-statusbar:\s*28px/);
    expect(tokens).toMatch(/--type-caption:\s*400 14px\/20px/);
  });

  it('shows running work before the bell and opens the source of a dismissed failure', async () => {
    vi.useFakeTimers();
    try {
      const open = vi.fn();
      render(
        <StatusBar
          onOpenWork={open}
          end={<button type="button">알림</button>}
        />,
      );
      const setup = runningWork.start('broadcastSetup');
      const importJob = runningWork.start('powerpoint');
      expect(screen.queryByText('방송 설정 중')).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(300));
      const bell = screen.getByRole('button', {name: '알림'});
      expect(bell.previousElementSibling?.lastElementChild?.textContent).toBe(
        'PowerPoint 가져오기 중',
      );
      act(() => {
        setup.fail();
        importJob.done();
      });
      expect(screen.queryByText('PowerPoint 가져오기 중')).toBeNull();
      const failure = screen.getByRole('button', {
        name: '방송 설정을 완료하지 못했습니다.',
      });
      expect(bell.previousElementSibling?.lastElementChild).toBe(failure);
      fireEvent.click(failure);
      expect(open).toHaveBeenCalledExactlyOnceWith('youtube');
      expect(screen.queryByText('방송 설정을 완료하지 못했습니다.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('shows the selected clock at the beginning of the status bar', () => {
  const view = render(<StatusBar />);
  expect(view.container.querySelector('time')).toBeNull();
  view.rerender(<StatusBar showClock />);
  expect(
    view.container.querySelector('footer')?.firstElementChild?.tagName,
  ).toBe('TIME');
});
