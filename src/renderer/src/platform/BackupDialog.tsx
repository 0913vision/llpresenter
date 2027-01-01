import {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import {useHistoryFocus} from '@renderer/platform/undo/listHistory';
import {relativeTimeText} from '@renderer/platform/relativeTimeText';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {ListRow} from '@renderer/ui/lists/ListRow';
import type {VersionSummary} from '@core/schema/common/versions';
import styles from './BackupDialog.module.css';

interface Props<T> {
  readonly openLabel: string;
  readonly name: string;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly failed: () => void;
  readonly list: () => Promise<readonly VersionSummary[] | undefined>;
  readonly read: (key: string) => Promise<T | undefined>;
  readonly count: (count: number) => string;
  readonly preview: (
    data: T,
    version: VersionSummary,
    title: string,
  ) => ReactNode;
  readonly onOpen: (data: T, version: VersionSummary) => void;
}

export function BackupDialog<T>({
  openLabel,
  name,
  busy,
  onClose,
  failed,
  list: load,
  read,
  count: describe,
  preview: renderPreview,
  onOpen,
}: Props<T>): JSX.Element {
  const listVersions = useEffectEvent(load);
  const readVersion = useEffectEvent(read);
  const onFailed = useEffectEvent(failed);
  const [versions, setVersions] = useState<readonly VersionSummary[] | null>(
    null,
  );
  const [key, setKey] = useState<string>();
  const [preview, setPreview] = useState<{
    key: string;
    data: T;
  } | null>(null);
  const [now] = useState(() => new Date());
  const list = useRef<HTMLDivElement>(null);
  const selected = versions?.find(row => row.key === key);
  const focusRow = useHistoryFocus(list);
  const focusFirst = useEffectEvent(() => {
    const first = versions?.[0];
    if (
      first &&
      list.current?.closest('[role="dialog"]') === document.activeElement
    ) {
      focusRow(first.key);
    }
  });
  useLayoutEffect(() => {
    focusFirst();
  }, [versions]);
  useEffect(() => {
    let active = true;
    listVersions()
      .then(rows => {
        if (!active) return;
        if (!rows) {
          onFailed();
          return;
        }
        setVersions(rows);
        setKey(rows[0]?.key);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!key) return;
    let active = true;
    readVersion(key)
      .then(data => {
        if (!active) return;
        if (data !== undefined) {
          setPreview({key, data});
          return;
        }
        setVersions(previous => previous?.filter(row => row.key !== key) ?? []);
        setKey(versions?.find(row => row.key !== key)?.key);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [key, versions]);
  const open = (): void => {
    if (!busy && selected && preview?.key === selected.key) {
      onOpen(preview.data, selected);
    }
  };
  const empty = versions?.length === 0;
  return (
    <Dialog
      title="백업"
      subtitle={{text: name}}
      size="l"
      height={700}
      initialFocus="surface"
      onCancel={() => {
        if (!busy) onClose();
      }}
      cancelLabel={empty ? null : undefined}
      primary={
        empty
          ? {label: '닫기', onSelect: onClose}
          : {
              label: openLabel,
              disabled: busy || !key || preview?.key !== key,
              onSelect: open,
            }
      }
      aside={
        empty ? undefined : (
          <div
            ref={list}
            onKeyDown={event => {
              if (
                event.key === 'Enter' &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey
              ) {
                event.preventDefault();
                open();
              }
            }}
            onDoubleClick={event => {
              if (
                event.target instanceof Element &&
                event.target.closest('[role="option"]')
              ) {
                open();
              }
            }}
          >
            <ListBox inset label="백업" selected={key} onSelect={setKey}>
              {versions?.map(row => {
                const title = relativeTimeText(row.time, now);
                const count = describe(row.count);
                return (
                  <ListRow
                    key={row.key}
                    value={row.key}
                    title={title}
                    sub={[count]}
                    accessibleName={`${title} ${count}`}
                  />
                );
              })}
            </ListBox>
          </div>
        )
      }
    >
      {empty ? (
        <p className={styles.empty}>백업 없음</p>
      ) : preview && selected?.key === preview.key ? (
        renderPreview(
          preview.data,
          selected,
          relativeTimeText(selected.time, now),
        )
      ) : null}
    </Dialog>
  );
}
