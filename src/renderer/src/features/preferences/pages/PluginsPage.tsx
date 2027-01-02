import {useState, type JSX} from 'react';
import type {PluginCommand, PluginEntry} from '@core/schema/plugins/state';
import {CheckRow} from '@renderer/ui/choices/Checkbox';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {
  PLUGIN_STARTING,
  runPlugin,
  usePlugins,
} from '@renderer/features/plugins/usePlugins';
import {logFailure} from '@renderer/platform/logFailure';
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import styles from './PluginsPage.module.css';

const LABELS: Record<PluginEntry['status'], string> = {
  off: '꺼짐',
  starting: '시작 중',
  on: '켜짐',
  problem: '문제',
};
const MODE_KEY = 'llp.draft.plugins.developer';
type Draft = 'a' | 'b' | 'c';
interface Actions {
  readonly busy: boolean;
  readonly run: (command: PluginCommand) => void;
}

function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (cause) {
    logFailure(window.llp, 'Could not read plugin draft settings', cause);
    return null;
  }
}

export function readPluginDraft(): Draft {
  const draft = readSetting('llp.draft.plugins');
  return draft === 'b' || draft === 'c' ? draft : 'a';
}

export function PluginsPage({
  draft = readPluginDraft(),
  developer = false,
}: {
  readonly draft?: Draft;
  readonly developer?: boolean;
}): JSX.Element {
  const {entries} = usePlugins();
  const [mode, setMode] = useState(
    () => draft === 'a' && readSetting(MODE_KEY) === 'true',
  );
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
      .catch((cause: unknown) => {
        logFailure(window.llp, 'Could not complete plugin command', cause);
        setBusy(false);
      });
  };
  const actions = {busy, run};
  const tools = <PluginTools {...actions} draft={draft} />;
  const folders = entries.filter(entry => !entry.available);
  const visible = entries.filter(entry => entry.available || mode);
  return (
    <>
      {developer ? (
        <>
          <PropertyGroup>
            {tools}
            <Button
              size="md"
              onClick={() => window.llp?.window.openLogFolder()}
            >
              기록 폴더 열기
            </Button>
          </PropertyGroup>
          <DeveloperTable entries={entries.filter(entry => entry.available)} />
        </>
      ) : (
        <>
          <div className={styles.heading}>
            <h1>플러그인</h1>
            {draft === 'a' ? (
              <CheckRow
                label="개발자 모드"
                checked={mode}
                onChange={checked => {
                  setMode(checked);
                  try {
                    localStorage.setItem(MODE_KEY, String(checked));
                  } catch (cause) {
                    logFailure(
                      window.llp,
                      'Could not save plugin developer mode',
                      cause,
                    );
                  }
                }}
              />
            ) : null}
            {draft === 'b' ? tools : null}
          </div>
          <PropertyGroup>
            {visible.length === 0 ? (
              <NoPlugins />
            ) : (
              <ul className={styles.list}>
                {visible.map(entry => (
                  <PluginRow
                    key={entry.key}
                    entry={entry}
                    {...actions}
                    display={mode ? 'developer' : draft}
                  />
                ))}
              </ul>
            )}
          </PropertyGroup>
          {mode ? <PropertyGroup>{tools}</PropertyGroup> : null}
        </>
      )}
      {(developer || draft === 'b') && folders.length > 0 ? (
        <PropertyGroup title="읽을 수 없는 폴더">
          <ul className={styles.list}>
            {folders.map(entry => (
              <li className={styles.entry} key={entry.key}>
                <TruncatedText
                  className={styles.name}
                  text={entry.folderName ?? entry.name}
                />
                {developer ? (
                  <span className={styles.reason}>{entry.reason}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </PropertyGroup>
      ) : null}
      {error === undefined ? null : (
        <p role="alert" className={styles.problem}>
          {developer || mode ? error : '플러그인 작업을 완료하지 못했습니다.'}
        </p>
      )}
    </>
  );
}

function NoPlugins(): JSX.Element {
  return (
    <div className={styles.empty}>
      <EmptyState compact text="플러그인 없음" />
    </div>
  );
}

function PluginTools({
  busy,
  run,
  draft,
}: Actions & {readonly draft: Draft}): JSX.Element {
  const folder = {
    disabled: busy,
    size: 'md',
    onClick: () => run({kind: 'folder'}),
  } as const;
  const refresh = {
    disabled: busy,
    size: 'md',
    onClick: () => run({kind: 'refresh'}),
  } as const;
  return (
    <div className={styles.actions}>
      {draft === 'b' ? (
        <>
          <IconButton
            {...folder}
            icon="folderopen"
            label="플러그인 폴더 열기"
          />
          <IconButton {...refresh} icon="refresh" label="새로 고침" />
        </>
      ) : (
        <>
          <Button {...folder}>플러그인 폴더 열기</Button>
          <Button {...refresh}>새로 고침</Button>
        </>
      )}
    </div>
  );
}

function PluginRow({
  entry,
  busy,
  run,
  display,
}: Actions & {
  readonly entry: PluginEntry;
  readonly display: Draft | 'developer';
}): JSX.Element {
  const failed = entry.status === 'problem';
  const detail = failed ? '시작하지 못했습니다.' : entry.description?.trim();
  const restart = () => run({kind: 'restart', key: entry.key});
  const name = entry.available ? entry.name : (entry.folderName ?? entry.name);
  return (
    <li className={styles.entry}>
      <div className={styles.line}>
        <CheckRow
          className={styles.check}
          label={name}
          meta={display === 'b' ? entry.version : undefined}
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
          display === 'b' ? (
            <IconButton
              size="md"
              icon="refresh"
              label="다시 시작"
              disabled={busy}
              onClick={restart}
            />
          ) : (
            <Button size="md" variant="ghost" disabled={busy} onClick={restart}>
              다시 시작
            </Button>
          )
        ) : null}
      </div>
      {detail ? (
        <TruncatedText className={styles.details} text={detail} />
      ) : null}
      {display === 'developer' ? (
        <>
          {entry.available ? (
            <span className={styles.caption}>
              {entry.version} {entry.folderName}
            </span>
          ) : null}
          {entry.reason ? (
            <span className={styles.reason}>{entry.reason}</span>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

function DeveloperTable({
  entries,
}: {
  readonly entries: readonly PluginEntry[];
}): JSX.Element {
  if (entries.length === 0) return <NoPlugins />;
  return (
    <PropertyGroup>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>이름</th>
            <th>ID</th>
            <th>버전</th>
            <th>폴더</th>
            <th>상태</th>
            <th>이유</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(entry => (
            <tr key={entry.key}>
              <td>{entry.name}</td>
              <td>{entry.id}</td>
              <td>{entry.version}</td>
              <td>{entry.folderName}</td>
              <td>{LABELS[entry.status]}</td>
              <td>{entry.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PropertyGroup>
  );
}
