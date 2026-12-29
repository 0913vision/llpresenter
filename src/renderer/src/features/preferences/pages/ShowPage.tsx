import {
  withPreferenceDefaults,
  type TargetDefaults,
} from '@core/schema/app/preferences';
import {SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import type {ScreenKind} from '@core/schema/screens/theme';
import styles from '../PreferenceRows.module.css';
import type {JSX} from 'react';
import {
  CLEAR_FADE_LIMIT_MS,
  DEFAULT_CLEAR_FADE,
} from '@core/schema/live/clearFade';
import {clearName} from '@core/live';
import {
  PropertyCheckbox,
  PropertyGroup,
  PropertyRow,
} from '@renderer/ui/panels/PropertyRow';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {SegmentedRow, CheckboxRow} from '../PreferenceRows';
import type {PageProps} from './pageProps';

const LAST_SLIDE_OPTIONS = [
  {value: 'stop', label: '멈춤'},
  {value: 'nextItem', label: '다음 항목으로'},
] as const;

const CLEAR_TARGETS = [
  'all',
  'slide',
  'media',
  'prop',
  'audio',
  'message',
] as const;

const SCREEN_LABELS = {
  audience: '회중 화면',
  stage: '무대 화면',
  broadcast: '방송 화면',
};

const TARGET_ROWS = [
  {key: 'message', label: '메시지'},
  {key: 'graphic', label: '그래픽'},
  {key: 'macro', label: '매크로 동작'},
] as const;

function TargetDefaultsGroup({edits}: PageProps): JSX.Element | null {
  const {preferences, lockedReason, change} = edits;
  if (!preferences) return null;

  function update(
    key: keyof TargetDefaults,
    kind: ScreenKind,
    checked: boolean,
  ): void {
    change(stored => {
      const current = withPreferenceDefaults(stored).show.targetDefaults[key];
      const next = checked
        ? SCREEN_KIND_ORDER.filter(
            value => value === kind || current.includes(value),
          )
        : current.filter(value => value !== kind);
      if (next.length === 0) return stored;
      return {
        ...stored,
        show: {
          ...stored.show,
          targetDefaults: {...stored.show?.targetDefaults, [key]: next},
        },
      };
    });
  }

  return (
    <PropertyGroup title="보낼 화면 기본값">
      {TARGET_ROWS.map(({key, label}) => {
        const selected = preferences.show.targetDefaults[key];
        return (
          <PropertyRow key={key} label={label}>
            {({controlId, labelId}) => (
              <span
                id={controlId}
                role="group"
                aria-labelledby={labelId}
                className={styles.targets}
              >
                {SCREEN_KIND_ORDER.map(kind => {
                  const checked = selected.includes(kind);
                  const reason =
                    lockedReason ??
                    (checked && selected.length === 1
                      ? '화면을 하나 이상 선택하십시오.'
                      : undefined);
                  return (
                    <PropertyCheckbox
                      key={kind}
                      label={SCREEN_LABELS[kind]}
                      checked={checked}
                      disabled={reason !== undefined}
                      title={reason}
                      onChange={next => update(key, kind, next)}
                    />
                  );
                })}
              </span>
            )}
          </PropertyRow>
        );
      })}
    </PropertyGroup>
  );
}

/** The 진행 page of the 환경설정 window; null until the preferences are read. */
export function ShowPage({edits}: PageProps): JSX.Element | null {
  const {preferences, lockedReason, change} = edits;
  if (preferences === null) return null;
  return (
    <>
      <PropertyGroup title="예배 순서">
        <SegmentedRow
          label="마지막 슬라이드에서"
          disabled={lockedReason !== undefined}
          title={lockedReason}
          options={LAST_SLIDE_OPTIONS}
          value={preferences.show.atLastSlide}
          onChange={atLastSlide =>
            change(stored => ({
              ...stored,
              show: {...stored.show, atLastSlide},
            }))
          }
        />
        <CheckboxRow
          label="이어서 보여 주기"
          disabled={lockedReason !== undefined}
          title={lockedReason}
          checked={preferences.show.continuousGrid}
          onChange={continuousGrid =>
            change(stored => ({
              ...stored,
              show: {...stored.show, continuousGrid},
            }))
          }
        />
        <CheckboxRow
          label="지난 순서 흐리게"
          disabled={lockedReason !== undefined}
          title={lockedReason}
          checked={preferences.show.dimPastItems}
          onChange={dimPastItems =>
            change(stored => ({
              ...stored,
              show: {...stored.show, dimPastItems},
            }))
          }
        />
        <CheckboxRow
          label="진행 슬라이드 두 번 클릭해서 준비로 이동하기"
          disabled={lockedReason !== undefined}
          title={lockedReason}
          checked={preferences.show.doubleClickPrep}
          onChange={doubleClickPrep =>
            change(stored => ({
              ...stored,
              show: {...stored.show, doubleClickPrep},
            }))
          }
        />
      </PropertyGroup>
      <PropertyGroup title="지우기 페이드">
        {CLEAR_TARGETS.map(target => {
          const label = clearName(target);
          const value = preferences.clearKeys[target] ?? DEFAULT_CLEAR_FADE;
          const update = (next: typeof value): void =>
            change(stored => ({
              ...stored,
              clearKeys: {...stored.clearKeys, [target]: next},
            }));
          return (
            <PropertyRow key={target} label={label}>
              {({controlId}) => (
                <>
                  <NumberField
                    id={controlId}
                    aria-label={`${label} 지우기 시간`}
                    value={value.fade ? value.durationMs / 1000 : 0}
                    min={0}
                    max={CLEAR_FADE_LIMIT_MS / 1000}
                    step={0.1}
                    unit="초"
                    disabled={lockedReason !== undefined}
                    updateOn="commit"
                    onChange={seconds =>
                      update({
                        fade: seconds > 0,
                        durationMs: Math.round(seconds * 1000),
                      })
                    }
                  />
                </>
              )}
            </PropertyRow>
          );
        })}
      </PropertyGroup>
      <TargetDefaultsGroup edits={edits} />
    </>
  );
}
