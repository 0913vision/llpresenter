import type {JSX} from 'react';
import {Icon} from '@renderer/ui/Icon';
import {Button} from '@renderer/ui/buttons/Button';
import {CheckRow} from '@renderer/ui/choices/Checkbox';
import {PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './ScreenTargetsRow.module.css';

/** The screens a message or graphic goes to: every screen, or the ones named. */
export type ScreenTargets<Id extends string> = readonly Id[] | 'all';

/** Turns one screen on or off; from 모든 화면 it leaves that screen alone on. */
function toggled<Id extends string>(
  targets: ScreenTargets<Id>,
  id: Id,
): ScreenTargets<Id> {
  if (targets === 'all') return [id];
  return targets.includes(id)
    ? targets.filter(value => value !== id)
    : [...targets, id];
}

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
  const variant = new URLSearchParams(window.location.hash.slice(1)).get(
    'targets',
  );
  const checks = variant === 'a' || variant === 'c';
  const selected = (id: Id): boolean =>
    targets === 'all' || targets.includes(id);
  const toggleCheck = (id: Id): void => {
    onChange(
      targets === 'all'
        ? screens.filter(screen => screen.id !== id).map(screen => screen.id)
        : toggled(targets, id),
    );
  };
  return (
    <PropertyRow label="보낼 화면" alignTop>
      {({controlId}) => (
        <div>
          <div
            id={controlId}
            role="group"
            aria-label="보낼 화면"
            className={
              variant === 'b'
                ? `${styles.targets} ${styles.draftButtons}`
                : styles.targets
            }
          >
            {all && checks ? (
              <CheckRow
                label="모든 화면"
                checked={
                  targets === 'all' ||
                  (screens.length > 0 &&
                    screens.every(screen => selected(screen.id)))
                }
                onChange={checked => onChange(checked ? 'all' : [])}
                disabled={locked}
              />
            ) : all ? (
              <Button
                disabled={locked}
                aria-pressed={targets === 'all'}
                onClick={() => onChange(targets === 'all' ? [] : 'all')}
              >
                {variant === 'b' && targets === 'all' ? (
                  <Icon name="check" size={12} />
                ) : null}
                모든 화면
              </Button>
            ) : null}
            {screens.map(screen =>
              checks ? (
                <CheckRow
                  key={screen.id}
                  label={screen.name || '이름 없음'}
                  checked={selected(screen.id)}
                  onChange={() => toggleCheck(screen.id)}
                  disabled={locked}
                />
              ) : (
                <Button
                  key={screen.id}
                  disabled={locked}
                  aria-pressed={
                    variant === 'b'
                      ? selected(screen.id)
                      : targets !== 'all' && targets.includes(screen.id)
                  }
                  onClick={() =>
                    variant === 'b'
                      ? toggleCheck(screen.id)
                      : onChange(toggled(targets, screen.id))
                  }
                >
                  {variant === 'b' && selected(screen.id) ? (
                    <Icon name="check" size={12} />
                  ) : null}
                  {screen.name || '이름 없음'}
                </Button>
              ),
            )}
          </div>
          {variant === 'c' && targets !== 'all' && targets.length === 0 ? (
            <div className={styles.warning}>화면을 하나 이상 선택하십시오.</div>
          ) : null}
        </div>
      )}
    </PropertyRow>
  );
}
