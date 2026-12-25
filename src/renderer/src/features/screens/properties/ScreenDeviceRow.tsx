import type {JSX} from 'react';
import type {MonitorInfo, MonitorList} from '@core/schema/screens/monitors';
import type {Screen} from '@core/schema/screens/screens';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';

/** The saved full screen device; the control monitor is never offered. */
export function ScreenDeviceRow({
  screen,
  monitors,
  assigned,
  assign,
  reason,
}: {
  readonly screen: Screen;
  readonly monitors: MonitorList;
  readonly assigned: MonitorInfo | undefined;
  readonly assign: (monitor: MonitorInfo) => void;
  readonly reason: string | undefined;
}): JSX.Element | null {
  if (screen.method !== 'fullscreen') return null;
  const choices = monitors.filter(
    monitor => !monitor.hasMainWindow && monitor.id !== undefined,
  );
  const current = assigned ?? screen.display;
  const disabledReason =
    reason ?? (choices.length === 0 ? '다른 모니터가 없습니다.' : undefined);
  const options =
    localStorage.getItem('llpSelectCapture') === 'true'
      ? Array.from({length: 40}, (_, index) => ({
          value: String(index + 1),
          label: `모니터 ${index + 1}`,
          meta: `화면 ${index + 1}`,
        }))
      : choices.map(monitor => ({
          value: String(monitor.id),
          label: `모니터 ${monitor.number}`,
          meta: monitor.name,
        }));
  return (
    <PropertyRow label="장치">
      {({controlId}) => (
        <SelectMenu
          id={controlId}
          disabled={disabledReason !== undefined}
          title={disabledReason}
          block
          menuLabel="장치"
          value={
            localStorage.getItem('llpSelectCapture') === 'true'
              ? '2'
              : current?.id?.toString()
          }
          valueText={
            current === undefined ? undefined : `모니터 ${current.number}`
          }
          meta={current?.name}
          options={options}
          onChange={value => {
            const monitor = choices.find(item => String(item.id) === value);
            if (monitor !== undefined) assign(monitor);
          }}
        />
      )}
    </PropertyRow>
  );
}
