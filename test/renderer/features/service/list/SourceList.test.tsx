import {act, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {createServiceId} from '@core/schema/common/ids';
import {useState, type JSX} from 'react';
import type {SourceRow} from '@renderer/features/service/list/useSourceActions';
import type {ServiceSource} from '@renderer/features/service/list/serviceSource';
import {SourceList} from '@renderer/features/service/list/SourceList';
import {ids, serviceEntries, templateEntries} from '@fixtures/core/serviceList';

const newer: ServiceEntry = {
  id: createServiceId('40000000-0000-4000-8000-000000000003'),
  name: '추수감사 예배',

  access: 'editable',
};

function names(): readonly string[] {
  return screen.getAllByRole('option').map(option => option.textContent);
}

describe('SourceList', () => {
  it('orders services by name', () => {
    render(
      <SourceList
        templates={[]}
        services={[
          {...newer, name: '가 예배'},
          {...newer, id: ids.past, name: '나 예배'},
        ]}
        selected={null}
        onSelect={() => undefined}
        withEmpty={false}
      />,
    );
    expect(names()).toEqual(['가 예배', '나 예배']);
  });
  it('lists 빈 예배, the 템플릿, and the services by name with counts', () => {
    render(
      <SourceList
        templates={templateEntries}
        services={[...serviceEntries, newer]}
        selected={{kind: 'template', id: ids.template}}
        onSelect={() => undefined}
        withEmpty
      />,
    );
    expect(names()).toEqual([
      '빈 예배',
      '주일 예배항목 3개',
      '지난 주일 예배항목 1개',
      '추수감사 예배',
    ]);
    expect(
      screen
        .getByRole('option', {name: /^주일 예배/})
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByRole('group', {name: '템플릿'})).toBeDefined();
    expect(screen.getByRole('group', {name: '지난 예배'})).toBeDefined();
  });

  it('reports the source of the row the operator picks', async () => {
    const onSelect = vi.fn();
    render(
      <SourceList
        templates={templateEntries}
        services={serviceEntries}
        selected={null}
        onSelect={onSelect}
        withEmpty
      />,
    );
    await userEvent.click(screen.getByRole('option', {name: /지난 주일 예배/}));
    await userEvent.click(screen.getByRole('option', {name: '빈 예배'}));
    expect(onSelect.mock.calls).toEqual([
      [{kind: 'service', id: ids.past}],
      [{kind: 'empty'}],
    ]);
  });

  it('leaves out 빈 예배 and groups with no rows', () => {
    render(
      <SourceList
        templates={[]}
        services={serviceEntries}
        selected={null}
        onSelect={() => undefined}
        withEmpty={false}
      />,
    );
    expect(names()).toEqual(['지난 주일 예배항목 1개']);
    expect(screen.queryByRole('group', {name: '템플릿'})).toBeNull();
  });

  it('offers 다시 시도 when a list could not be read', async () => {
    const onRetry = vi.fn();
    const {rerender} = render(
      <SourceList
        templates={[]}
        services={serviceEntries}
        selected={null}
        onSelect={() => undefined}
        withEmpty
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('목록을 모두 읽을 수 없습니다.')).toBeDefined();
    await userEvent.click(screen.getByRole('button', {name: '다시 시도'}));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(
      <SourceList
        templates={[]}
        services={serviceEntries}
        selected={null}
        onSelect={() => undefined}
        withEmpty
      />,
    );
    expect(screen.queryByRole('button', {name: '다시 시도'})).toBeNull();
  });
});

describe('delayed source restoration', () => {
  function openList() {
    let restore: SourceRow['focusAfterDelete'];
    function List({restored}: {readonly restored: boolean}): JSX.Element {
      const [selected, select] = useState<ServiceSource>({kind: 'empty'});
      return (
        <SourceList
          templates={restored ? templateEntries : []}
          services={serviceEntries}
          selected={selected}
          onSelect={select}
          withEmpty
          onRowMenu={(_, row) => {
            restore = row.focusAfterDelete;
          }}
        />
      );
    }
    const view = render(<List restored />);
    const template = screen.getAllByRole('option')[1];
    if (!template) throw new Error('Missing template');
    fireEvent.contextMenu(template);
    view.rerender(<List restored={false} />);
    if (!restore) throw new Error('Missing restore action');
    act(() => restore?.('undo'));
    return () => view.rerender(<List restored />);
  }

  it('keeps the row clicked while waiting for the restored template', async () => {
    const publish = openList();
    const service = screen.getAllByRole('option').at(-1);
    if (!service) throw new Error('Missing service');
    await userEvent.click(service);
    publish();
    expect(service.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(service);
  });

  it('selects and focuses the restored template without further input', () => {
    const publish = openList();
    publish();
    const template = screen.getAllByRole('option')[1];
    expect(template?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(template);
  });
});
