import {settle} from '@renderer/platform/settle';
import {useState, type JSX} from 'react';
import {BackupDialog} from '@renderer/platform/BackupDialog';
import type {Service} from '@core/schema/services/service';
import {useShow} from '@renderer/session/show/showStore';
import {DialogBox} from '@renderer/ui/popups/Dialog';
import {Icon} from '@renderer/ui/Icon';
import {classNames} from '@renderer/ui/classNames';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {useServicePicker} from '../order/picker/useServicePicker';
import {asServiceId} from './serviceEdits';
import {treeRows} from './serviceTree';
import styles from './ServiceDialogs.module.css';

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
  target,
  onOpened,
}: {
  readonly onClose: () => void;
  readonly target?: {readonly id: Service['id']; readonly name: string};
  readonly onOpened?: () => void;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element {
  const [serviceId] = useState(
    () => target?.id ?? asServiceId(useShow.getState().serviceId),
  );
  const [name] = useState(() => target?.name ?? useShow.getState().serviceName);
  const picker = useServicePicker(onProblem);
  const api = window.llp;
  return (
    <>
      <BackupDialog
        openLabel="사본으로 열기"
        name={name}
        busy={picker.busy}
        onClose={onClose}
        failed={() => {
          onProblem(
            warningNotice('service-versions', '예배를 불러올 수 없습니다.'),
          );
          onClose();
        }}
        list={async () => {
          if (!api || !serviceId) return undefined;
          const result = await settle(
            api,
            'Could not list service versions',
            () => api.service.versions({kind: 'list', serviceId}),
          );
          return result?.kind === 'list' ? result.versions : undefined;
        }}
        read={async key => {
          if (!api || !serviceId) return undefined;
          const result = await settle(
            api,
            'Could not read a service version',
            () => api.service.versions({kind: 'read', serviceId, key}),
          );
          return result?.kind === 'read' ? result : undefined;
        }}
        count={count => `항목 ${count}개`}
        preview={(data, version, title) => (
          <Preview service={data.service} title={title} count={version.count} />
        )}
        onOpen={(data, {key}) => {
          if (!api || !serviceId) return;
          picker.select(
            {id: serviceId, name: data.copyName},
            async () => {
              const result = await api.service.versions({
                kind: 'copy',
                serviceId,
                key,
              });
              return result.kind === 'copy' ? result.id : null;
            },
            () => {
              onClose();
              onOpened?.();
            },
          );
        }}
      />
      {picker.guardDialog}
    </>
  );
}
