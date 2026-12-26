import {useState, type JSX} from 'react';
import type {PluginCommand, PluginEntry} from '@core/schema/plugins/state';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {Button} from '@renderer/ui/buttons/Button';
import {
  PLUGIN_STARTING,
  runPlugin,
  usePlugins,
} from '@renderer/features/plugins/usePlugins';
import {
  PropertyCheckRow,
  PropertyControl,
  PropertyGroup,
} from '@renderer/ui/panels/PropertyRow';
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
    <PropertyGroup>
      {entries.length === 0 ? (
        <div className={styles.empty}>
          <EmptyState compact text="플러그인 없음" />
        </div>
      ) : null}
      {entries.map(entry => (
        <PropertyCheckRow
          key={entry.key}
          label={entry.name}
          checked={entry.enabled}
          disabled={busy || !entry.available}
          title={entry.reason}
          onChange={enabled => run({kind: 'enable', key: entry.key, enabled})}
        >
          <div className={styles.entry}>
            <div className={styles.details}>
              {entry.version === undefined ? null : (
                <span>{entry.version}</span>
              )}
              <span
                className={
                  entry.status === 'problem' ? styles.problem : undefined
                }
                title={
                  entry.reason ??
                  (entry.status === 'starting' ? PLUGIN_STARTING : undefined)
                }
              >
                {LABELS[entry.status]}
              </span>
              {entry.reason === undefined ? null : <span>{entry.reason}</span>}
              {entry.description === undefined ? null : (
                <span>{entry.description}</span>
              )}
            </div>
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
        </PropertyCheckRow>
      ))}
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
  );
}
