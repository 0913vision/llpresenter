import type {JSX} from 'react';
import {MISSING_TARGET_REASON, selectedScreens} from '@core/overlays';
import {PropertyCheckbox, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './ScreenTargetsRow.module.css';

/** The screens a message or graphic goes to: every screen, or the ones named. */
export type ScreenTargets<Id extends string> = readonly Id[] | 'all';

/**
 * 보낼 화면: a toggle for each screen, and first 모든 화면 when `all` is on,
 * which also covers the screens made later.
 */
export function ScreenTargetsRow<Id extends string>({
  screens,
  targets,
  onChange,
  all = true,
  locked = false,
}: {
  readonly screens: ReadonlyArray<{readonly id: Id; readonly name: string}>;
  readonly targets: ScreenTargets<Id>;
  readonly onChange: (targets: ScreenTargets<Id>) => void;
  readonly all?: boolean;
  readonly locked?: boolean;
}): JSX.Element {
  const selected = selectedScreens(targets, screens);
  const everyScreen =
    targets === 'all' ||
    (screens.length > 0 &&
      screens.every(screen => selected.includes(screen.id)));
  return (
    <PropertyRow label="보낼 화면" alignTop>
      {({controlId}) => (
        <span id={controlId} role="group" aria-label="보낼 화면">
          <span className={styles.targets}>
            {all ? (
              <PropertyCheckbox
                label="모든 화면"
                checked={everyScreen}
                onChange={checked => onChange(checked ? 'all' : [])}
                disabled={locked}
              />
            ) : null}
            {screens.map(screen => (
              <PropertyCheckbox
                key={screen.id}
                label={screen.name || '이름 없음'}
                checked={selected.includes(screen.id)}
                onChange={checked =>
                  onChange(
                    checked
                      ? [...selected, screen.id]
                      : selected.filter(id => id !== screen.id),
                  )
                }
                disabled={locked}
              />
            ))}
          </span>
          {selected.length === 0 && !everyScreen ? (
            <span className={styles.warning}>{MISSING_TARGET_REASON}</span>
          ) : null}
        </span>
      )}
    </PropertyRow>
  );
}
