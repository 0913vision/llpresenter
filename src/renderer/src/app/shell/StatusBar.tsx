import {NDI_DEFAULT_FPS} from '@core/schema/screens/screens';
import {useSyncExternalStore, type JSX, type ReactNode} from 'react';
import {controlConflictReason} from '@core/screens';
import {useOutputStatuses} from '@renderer/features/screens/useOutputStatuses';
import {ndiAccelerationLabel} from '@renderer/features/screens/properties/ndiAcceleration';
import {useMonitors} from '@renderer/features/screens/useMonitors';
import {useScreenSummaries} from '@renderer/platform/screens/ScreenSummaries';
import {runningWork, type WorkPlace} from '@renderer/platform/runningWork';
import {BusyMark} from '@renderer/ui/tiles/BusyMark';
import {Icon} from '@renderer/ui/Icon';
import styles from './StatusBar.module.css';
import {Clock} from './Clock';

const WARNING_ICON_SIZE = 14;

/** The fixed-height status bar shows background work and conditions requiring attention. */
export function StatusBar({
  standby = false,
  showClock = false,
  saveState,
  end,
  onOpenWork,
}: {
  readonly standby?: boolean;
  readonly showClock?: boolean;
  readonly saveState?: 'saving' | 'failed' | undefined;
  /** What stays at the right end, such as the 알림 bell. */
  readonly end?: ReactNode;
  readonly onOpenWork?: (place: WorkPlace) => void;
}): JSX.Element {
  const screens = useScreenSummaries();
  const statuses = useOutputStatuses();
  const monitors = useMonitors();
  const jobs = useSyncExternalStore(
    runningWork.subscribe,
    runningWork.getSnapshot,
  );
  const messages = screens.flatMap(screen => {
    const status = statuses[screen.id];
    if (status === undefined || status.placement === 'off') return [];
    const problems: string[] = [];
    if (status.placement === 'ndi') {
      problems.push(
        `${screen.statusLabel} NDI ${screen.ndiFps ?? NDI_DEFAULT_FPS}fps`,
        ndiAccelerationLabel(status),
      );
    }
    if (status.controlConflict) {
      problems.push(
        `${screen.statusLabel}: ${controlConflictReason(status.monitor)}`,
      );
    } else if (status.placement === 'monitorMissing') {
      problems.push(`${screen.statusLabel} 창으로 표시 중`);
    }
    if (status.renderer === 'restarting') {
      problems.push(`${screen.statusLabel} 출력 창 다시 시작 중`);
    }
    if (status.renderer === 'limited') {
      problems.push(`${screen.statusLabel} 출력 창을 다시 열지 못했습니다.`);
    }
    if (status.fpsLow && status.fps !== null) {
      problems.push(
        `${screen.statusLabel} 프레임 속도가 낮습니다 (${Math.round(status.fps)}fps).`,
      );
    }
    return problems;
  });
  return (
    <footer className={styles.bar}>
      {showClock ? <Clock placement="bottom" /> : null}
      <div className={styles.entries}>
        <div role="status" className={styles.messages}>
          {standby ? <span>대기</span> : null}
          {monitors.some(monitor => monitor.identityUnavailable) ? (
            <span>모니터 정보를 확인하지 못했습니다.</span>
          ) : null}
          {saveState === 'failed' ? (
            <span role="alert">변경 내용을 저장하지 못했습니다.</span>
          ) : null}
          {messages.map((message, index) => (
            <span key={`${index}:${message}`}>{message}</span>
          ))}
        </div>
        {saveState === 'saving' ? (
          <BusyMark label="저장을 시도하는 중" />
        ) : null}
        {jobs.map(job =>
          job.failed ? (
            <button
              type="button"
              key={job.id}
              className={styles.workFailure}
              onClick={() => {
                const place = runningWork.acknowledge(job.id);
                if (place !== undefined) onOpenWork?.(place);
              }}
            >
              <Icon name="warning" size={WARNING_ICON_SIZE} />
              {job.label}
            </button>
          ) : (
            <BusyMark key={job.id} label={job.label} />
          ),
        )}
      </div>
      {end}
    </footer>
  );
}
