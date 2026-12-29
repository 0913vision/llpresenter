import {serviceActionLabels} from '../list/serviceActionLabels';
import type {JSX} from 'react';
import {Button} from '@renderer/ui/buttons/Button';
import {EmptyState} from '@renderer/ui/lists/EmptyState';

/** The 예배 순서 with no service open: 예배 없음 and 새 예배… to make one. */
export function NoServiceState({
  onNewService,
}: {
  readonly onNewService: () => void;
}): JSX.Element {
  return (
    <EmptyState
      text="예배 없음"
      action={
        <Button
          data-new-service
          icon="plus"
          disabled={window.llp === undefined}
          onClick={onNewService}
        >
          {serviceActionLabels.newService}
        </Button>
      }
    />
  );
}
