import {useMemo, type ComponentProps, type JSX} from 'react';
import type {Notice} from '@renderer/ui/popups/notices';
import {ServiceOrderList} from '../order/ServiceOrderList';
import type {ServiceTableParts} from '../order/serviceTableParts';
import {ServiceTableFooter} from './ServiceTableFooter';
import {ServiceTableHeader} from './ServiceTableHeader';
import styles from './ServiceTable.module.css';
import {useShow} from '@renderer/session/show/showStore';

function noProblem(): void {
  return undefined;
}

/** The 예배 순서 of 준비 as a table: one row per item with its 슬라이드 count. */
export function ServiceTableList(
  list: Omit<ComponentProps<typeof ServiceOrderList>, 'table' | 'workspace'>,
): JSX.Element {
  const serviceId = useShow(view => view.serviceId);
  const onProblem: (notice: Notice) => void = list.onProblem ?? noProblem;
  const table = useMemo<ServiceTableParts>(() => {
    return {
      header: <ServiceTableHeader />,
      rowClass: styles.row,
      sectionClass: styles.section,
      footer:
        serviceId === null ? null : (
          <ServiceTableFooter onProblem={onProblem} />
        ),
    };
  }, [serviceId, onProblem]);
  return (
    <div className={styles.table}>
      <ServiceOrderList {...list} workspace="prep" table={table} />
    </div>
  );
}
