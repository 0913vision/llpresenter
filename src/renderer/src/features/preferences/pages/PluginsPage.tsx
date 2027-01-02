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
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import type {PageProps} from './pageProps';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import styles from './PluginsPage.module.css';

const LABELS: Record<PluginEntry['status'], string> = {
  off: '꺼짐',
  starting: '시작 중',
  on: '켜짐',
  problem: '문제',
};

export function PluginsPage({edits}: PageProps): JSX.Element {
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
  const mode = edits.preferences?.general.pluginDeveloperMode ?? false;
  const visible = entries.filter(entry => entry.available || mode);
  return (
    <>
      <div className={styles.heading}>
        <h1>플러그인</h1>
        <CheckRow
          label="개발자 모드"
          checked={mode}
          disabled={
            edits.preferences === null || edits.lockedReason !== undefined
          }
          title={edits.lockedReason}
          onChange={pluginDeveloperMode =>
            edits.change(stored => ({
              ...stored,
              general: {...stored.general, pluginDeveloperMode},
            }))
          }
        />
      </div>
      <PropertyGroup>
        {visible.length === 0 ? (
          <div className={styles.empty}>
            <EmptyState compact text="플러그인 없음" />
          </div>
        ) : (
          <ul className={styles.list}>
            {visible.map(entry => (
              <PluginRow
                key={entry.key}
                entry={entry}
                mode={mode}
                busy={busy}
                run={run}
              />
            ))}
          </ul>
        )}
      </PropertyGroup>
      {mode ? (
        <PropertyGroup>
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
        </PropertyGroup>
      ) : null}
      {error === undefined ? null : (
        <p role="alert" className={styles.problem}>
          {mode ? error : '플러그인 작업을 완료하지 못했습니다.'}
        </p>
      )}
    </>
  );
}

function PluginRow({
  entry,
  mode,
  busy,
  run,
}: {
  readonly entry: PluginEntry;
  readonly mode: boolean;
  readonly busy: boolean;
  readonly run: (command: PluginCommand) => void;
}): JSX.Element {
  const caption = [entry.version, entry.folderName].join(' ').trim();
  const failed = entry.status === 'problem';
  const detail = failed ? '시작하지 못했습니다.' : entry.description?.trim();
  const name = entry.available ? entry.name : (entry.folderName ?? entry.name);
  return (
    <li className={styles.entry}>
      <div className={styles.line}>
        <CheckRow
          className={styles.check}
          label={name}
          checked={entry.enabled}
          disabled={busy || !entry.available}
          title={name}
          onChange={enabled => run({kind: 'enable', key: entry.key, enabled})}
        />
        {entry.status === 'starting' ? (
          <span className={styles.status} title={PLUGIN_STARTING}>
            {LABELS.starting}
          </span>
        ) : null}
        {failed ? (
          <span className={styles.problem}>{LABELS.problem}</span>
        ) : null}
        {failed && entry.enabled && entry.available ? (
          <Button
            size="md"
            variant="ghost"
            disabled={busy}
            onClick={() => run({kind: 'restart', key: entry.key})}
          >
            다시 시작
          </Button>
        ) : null}
      </div>
      {detail ? (
        <TruncatedText className={styles.details} text={detail} />
      ) : null}
      {mode && entry.available && caption ? (
        <span className={styles.caption}>{caption}</span>
      ) : null}
      {mode && entry.reason ? (
        <span className={styles.reason}>{entry.reason}</span>
      ) : null}
    </li>
  );
}
