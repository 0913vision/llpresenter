import {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
} from 'react';
import type {VersionSummary} from '@core/schema/services/serviceVersions';
import type {Service} from '@core/schema/services/service';
import {useShow} from '@renderer/session/show/showStore';
import {useHistoryFocus} from '@renderer/platform/undo/listHistory';
import {relativeTimeText} from '@renderer/platform/relativeTimeText';
import {Dialog, DialogBox} from '@renderer/ui/popups/Dialog';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {Icon} from '@renderer/ui/Icon';
import {classNames} from '@renderer/ui/classNames';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {useServicePicker} from '../order/picker/useServicePicker';
import {asServiceId, settle} from './serviceEdits';
import {treeRows} from './serviceTree';
import styles from './ServiceDialogs.module.css';

function onProblemFailure(error: unknown): void {
  console.error('Could not display service versions', error);
}

function Preview({
  service,
  title,
  count,
}: {
  readonly service: Service;
  readonly title: string;
  readonly count: number;
}): JSX.Element {
  return (
    <DialogBox title={title} meta={`항목 ${count}개`}>
      {treeRows(service.order, new Map()).map(row => (
        <div
          key={row.id}
          className={classNames(
            styles.item,
            row.header && styles.header,
            row.headerId !== undefined && styles.child,
          )}
        >
          {row.icon === undefined ? null : (
            <Icon name={row.icon} className={styles.icon} />
          )}
          <span className={classNames(styles.name, styles.label)}>
            {row.label}
          </span>
          {row.slides === undefined ? null : (
            <span className={styles.count}>{row.slides}</span>
          )}
        </div>
      ))}
    </DialogBox>
  );
}

export function VersionsDialog({
  onClose,
  onProblem,
}: {
  readonly onClose: () => void;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const [serviceId] = useState(() => asServiceId(useShow.getState().serviceId));
  const [name] = useState(() => useShow.getState().serviceName);
  const picker = useServicePicker(onProblem);
  const [versions, setVersions] = useState<readonly VersionSummary[] | null>(
    null,
  );
  const [key, setKey] = useState<string>();
  const [preview, setPreview] = useState<{
    key: string;
    service: Service;
    copyName: string;
  } | null>(null);
  const [now] = useState(() => new Date());
  const api = window.llp;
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
  const failed = useEffectEvent(() => {
    onProblem(warningNotice('service-versions', '예배를 불러오지 못했습니다.'));
    onClose();
  });
  useEffect(() => {
    if (!api || !serviceId) return;
    let active = true;
    settle(api, 'Could not list service versions', () =>
      api.service.versions({kind: 'list', serviceId}),
    )
      .then(result => {
        if (!active) return;
        if (result?.kind !== 'list') {
          failed();
          return;
        }
        setVersions(result.versions);
        setKey(result.versions[0]?.key);
      })
      .catch(onProblemFailure);
    return () => {
      active = false;
    };
  }, [api, serviceId]);
  useEffect(() => {
    if (!api || !serviceId || !key) return;
    let active = true;
    settle(api, 'Could not read a service version', () =>
      api.service.versions({kind: 'read', serviceId, key}),
    )
      .then(result => {
        if (!active) return;
        if (result?.kind === 'read') {
          setPreview({key, service: result.service, copyName: result.copyName});
          return;
        }
        setVersions(previous => previous?.filter(row => row.key !== key) ?? []);
        setKey(versions?.find(row => row.key !== key)?.key);
      })
      .catch(onProblemFailure);
    return () => {
      active = false;
    };
  }, [api, serviceId, key, versions]);
  const open = (): void => {
    if (!api || !serviceId || !key || preview?.key !== key || picker.busy) {
      return;
    }
    picker.select(
      {id: serviceId, name: preview.copyName},
      async () => {
        const result = await api.service.versions({
          kind: 'copy',
          serviceId,
          key,
        });
        if (result.kind !== 'copy') return null;
        return result.id;
      },
      onClose,
    );
  };
  const empty = versions?.length === 0;
  return (
    <>
      <Dialog
        title="이전 판"
        subtitle={{text: name}}
        size="l"
        height={700}
        initialFocus="surface"
        onCancel={() => {
          if (!picker.busy) onClose();
        }}
        cancelLabel={empty ? null : undefined}
        primary={
          empty
            ? {label: '닫기', onSelect: onClose}
            : {
                label: '사본으로 열기',
                disabled: picker.busy || !key || preview?.key !== key,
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
              <ListBox inset label="이전 판" selected={key} onSelect={setKey}>
                {versions?.map(row => {
                  const title = relativeTimeText(row.time, now);
                  const count = `항목 ${row.count}개${row.backup ? ', 백업' : ''}`;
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
          <p className={styles.empty}>이전 판 없음</p>
        ) : preview && selected?.key === preview.key ? (
          <Preview
            service={preview.service}
            title={relativeTimeText(selected.time, now)}
            count={selected.count}
          />
        ) : null}
      </Dialog>
      {picker.guardDialog}
    </>
  );
}
