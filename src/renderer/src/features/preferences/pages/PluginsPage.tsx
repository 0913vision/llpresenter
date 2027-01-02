import {useState, type JSX} from 'react';
import type {PluginCommand, PluginEntry} from '@core/schema/plugins/state';
import {CheckRow} from '@renderer/ui/choices/Checkbox';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {Button} from '@renderer/ui/buttons/Button';
import {
  PLUGIN_STARTING,
  runPlugin,
  usePlugins,
} from '@renderer/features/plugins/usePlugins';
import {PropertyControl, PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import styles from './PluginsPage.module.css';

const LABELS: Record<PluginEntry['status'], string> = {
  off: '꺼짐',
  starting: '시작 중',
  on: '켜짐',
  problem: '문제',
};

export function PluginsPage(): JSX.Element {
  const {entries} = usePlugins();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = (command: PluginCommand): void => {
    setBusy(true);
    setError(undefined);
    runPlugin(command)
      .then(reply => {
        setError(reply.error);
        setBusy(false);
      })
      .catch(() => {
        setBusy(false);
      });
  };
  return (
    <>
      <PropertyGroup>
        {entries.length === 0 ? (
          <div className={styles.empty}>
            <EmptyState compact text="플러그인 없음" />
          </div>
        ) : (
          <ul className={styles.list}>
            {entries.map(entry => (
              <PluginRow key={entry.key} entry={entry} busy={busy} run={run} />
            ))}
          </ul>
        )}
      </PropertyGroup>
      <PropertyGroup>
        <PropertyControl>
          <div className={styles.actions}>
            <Button
              size="md"
              disabled={busy}
              onClick={() => run({kind: 'folder'})}
            >
              플러그인 폴더 열기
            </Button>
            <Button
              size="md"
              disabled={busy}
              onClick={() => run({kind: 'refresh'})}
            >
              새로 고침
            </Button>
          </div>
        </PropertyControl>
        {error === undefined ? null : (
          <p role="alert" className={styles.problem}>
            {error}
          </p>
        )}
      </PropertyGroup>
    </>
  );
}

function PluginRow({
  entry,
  busy,
  run,
}: {
  readonly entry: PluginEntry;
  readonly busy: boolean;
  readonly run: (command: PluginCommand) => void;
}): JSX.Element {
  const reason = entry.reason?.trim() ? entry.reason : undefined;
  const detail = reason ?? entry.description?.trim();
  return (
    <li className={styles.entry} title={entry.description}>
      <div className={styles.line}>
        <CheckRow
          className={styles.check}
          label={entry.name}
          value={entry.version}
          checked={entry.enabled}
          disabled={busy || !entry.available}
          title={reason}
          onChange={enabled => run({kind: 'enable', key: entry.key, enabled})}
        />
        <span
          className={
            entry.status === 'problem' ? styles.problem : styles.status
          }
          title={
            reason ??
            (entry.status === 'starting' ? PLUGIN_STARTING : undefined)
          }
        >
          {LABELS[entry.status]}
        </span>
        {entry.status === 'problem' && entry.enabled && entry.available ? (
          <Button
            size="md"
            disabled={busy}
            onClick={() => run({kind: 'restart', key: entry.key})}
          >
            다시 시작
          </Button>
        ) : null}
      </div>
      {detail ? <span className={styles.details}>{detail}</span> : null}
    </li>
  );
}
