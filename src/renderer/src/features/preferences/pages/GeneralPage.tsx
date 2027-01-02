import type {JSX} from 'react';
import {UI_ZOOM} from '@core/schema/app/uiZoom';
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {CheckboxRow, CountRow, SelectRow} from '../PreferenceRows';
import {useUiZoom} from '../useUiZoom';
import styles from '../PreferenceRows.module.css';
import type {PageProps} from './pageProps';

const ZOOM_OPTIONS = Array.from(
  {length: (UI_ZOOM.max - UI_ZOOM.min) / UI_ZOOM.step + 1},
  (_, index) => {
    const percent = UI_ZOOM.min + index * UI_ZOOM.step;
    return {value: String(percent), label: `${percent}%`};
  },
);

/** 일반: 화면 확대, Windows 시작할 때 실행. */
export function GeneralPage({edits}: PageProps): JSX.Element | null {
  const {preferences, lockedReason, change} = edits;
  const zoom = useUiZoom();
  if (preferences === null) return null;
  const disabled = lockedReason !== undefined;
  return (
    <>
      <PropertyGroup>
        <SelectRow
          label="화면 확대"
          disabled={zoom.percent === null}
          options={ZOOM_OPTIONS}
          value={String(zoom.percent ?? UI_ZOOM.defaultPercent)}
          onChange={percent => zoom.setPercent(Number(percent))}
        />
        <SelectRow
          label="시계"
          disabled={disabled}
          title={lockedReason}
          options={[
            {value: 'toolbar', label: '위쪽 도구 줄'},
            {value: 'bottom', label: '왼쪽 아래'},
          ]}
          value={preferences.general.clockPosition}
          onChange={clockPosition =>
            change(stored => ({
              ...stored,
              general: {...stored.general, clockPosition},
            }))
          }
        />
        <CheckboxRow
          label="시작할 때 최대화"
          disabled={disabled}
          title={lockedReason}
          checked={preferences.general.startMaximized}
          onChange={startMaximized =>
            change(stored => ({
              ...stored,
              general: {...stored.general, startMaximized},
            }))
          }
        />
        <CheckboxRow
          label="Windows 시작할 때 실행"
          disabled={disabled}
          title={lockedReason}
          checked={preferences.general.launchAtLogin}
          onChange={launchAtLogin =>
            change(stored => ({
              ...stored,
              general: {...stored.general, launchAtLogin},
            }))
          }
        />
        <CheckboxRow
          label="원격 제어"
          disabled={disabled}
          title={lockedReason}
          checked={preferences.remote.enabled}
          onChange={enabled =>
            change(stored => ({...stored, remote: {...stored.remote, enabled}}))
          }
        />
        <CountRow
          label="원격 제어 포트"
          disabled={disabled}
          title={lockedReason}
          value={preferences.remote.port}
          min={1024}
          max={65535}
          unit=""
          onChange={port =>
            change(stored => ({...stored, remote: {...stored.remote, port}}))
          }
        />
      </PropertyGroup>
      <PropertyGroup>
        <CheckboxRow
          label="개발자 모드"
          checked={preferences.general.developerMode}
          disabled={disabled}
          title={lockedReason}
          onChange={developerMode =>
            change(stored => ({
              ...stored,
              general: {...stored.general, developerMode},
            }))
          }
        />
        <div className={styles.result}>
          기록 폴더와 문제 해결 도구를 메뉴에 표시합니다.
        </div>
      </PropertyGroup>
    </>
  );
}
