import type {JSX} from 'react';
import {lastBackupText} from '../lastBackupText';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {PropertyGroup, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {PREFERENCE_LIMITS} from '@core/schema/app/preferences';
import {PathRow, CheckboxRow, ValueActionRow} from '../PreferenceRows';
import {isServiceOnScreen} from '@core/schema/live/live';
import {useLive} from '@renderer/session/live';
import {
  BACKUP_SERVICE_ON,
  type LibraryLocationsState,
} from '../useLibraryLocations';
import type {PageProps} from './pageProps';

const FOLDER_NOTE =
  '앱을 다시 켜면 이 폴더를 사용하며 기존 파일은 옮기지 않습니다.';

/** 저장: 폴더, 백업. */
export function StoragePage({
  edits,
  locations,
}: PageProps & {
  readonly locations: LibraryLocationsState;
}): JSX.Element | null {
  const {preferences, lockedReason, change} = edits;
  const serviceOnScreen = useLive(
    ({state}) => state !== null && isServiceOnScreen(state),
  );
  if (preferences === null) return null;
  const disabled = lockedReason !== undefined;
  const backupDisabled = disabled || !preferences.backup.auto;
  const {view} = locations;
  const unavailable = disabled || view === null;
  return (
    <>
      <PropertyGroup title="폴더">
        <PathRow
          label="곡"
          path={view?.songs.path ?? ''}
          disabled={unavailable}
          title={locations.refusals.songsPath ?? lockedReason ?? FOLDER_NOTE}
          onChange={() => locations.choose('songsPath')}
        />
        <PathRow
          label="미디어"
          path={view?.media.path ?? ''}
          disabled={unavailable}
          title={locations.refusals.mediaPath ?? lockedReason ?? FOLDER_NOTE}
          onChange={() => locations.choose('mediaPath')}
        />
      </PropertyGroup>
      <PropertyGroup title="백업">
        <CheckboxRow
          label="자동 백업"
          disabled={disabled}
          title={lockedReason}
          checked={preferences.backup.auto}
          onChange={auto =>
            change(stored => ({...stored, backup: {...stored.backup, auto}}))
          }
        />
        <PathRow
          label="백업 폴더"
          path={view?.backup.path ?? ''}
          disabled={unavailable}
          title={locations.refusals.backupPath ?? lockedReason}
          onChange={() => locations.choose('backupPath')}
        />
        <PropertyRow label="수정 중">
          {({controlId}) => (
            <>
              <NumberField
                id={controlId}
                aria-label="수정 중 백업 간격"
                unit="분마다"
                readOnly={backupDisabled}
                title={lockedReason}
                value={preferences.backupIntervalMinutes}
                {...PREFERENCE_LIMITS.backupIntervalMinutes}
                updateOn="commit"
                onChange={backupIntervalMinutes =>
                  change(stored => ({...stored, backupIntervalMinutes}))
                }
              />
              <NumberField
                aria-label="수정 중 백업 개수"
                unit="개"
                readOnly={backupDisabled}
                title={lockedReason}
                value={preferences.backupCopies}
                {...PREFERENCE_LIMITS.backupCopies}
                updateOn="commit"
                onChange={backupCopies =>
                  change(stored => ({...stored, backupCopies}))
                }
              />
            </>
          )}
        </PropertyRow>
        <PropertyRow label="매일">
          {({controlId}) => (
            <NumberField
              id={controlId}
              unit="개"
              readOnly={backupDisabled}
              title={lockedReason}
              value={preferences.backup.keep}
              {...PREFERENCE_LIMITS.backupKeep}
              updateOn="commit"
              onChange={keep =>
                change(stored => ({
                  ...stored,
                  backup: {...stored.backup, keep},
                }))
              }
            />
          )}
        </PropertyRow>
        <ValueActionRow
          label="마지막 백업"
          value={lastBackupText(view?.lastBackup ?? null, new Date())}
          action="지금 백업"
          disabled={view === null || view.backingUp || serviceOnScreen}
          title={
            view?.backingUp
              ? '백업 중'
              : serviceOnScreen
                ? BACKUP_SERVICE_ON
                : undefined
          }
          onAction={locations.backUpNow}
        />
      </PropertyGroup>
    </>
  );
}
