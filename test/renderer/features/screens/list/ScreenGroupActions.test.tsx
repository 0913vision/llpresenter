import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ScreenGroupActions} from '@renderer/features/screens/list/ScreenGroupActions';
import {wideMonitorArrangement} from '@fixtures/renderer/features/screens/monitorArrangement';
import {screensDocument} from '@fixtures/core/screenDocuments';
import {installMenuTestHooks} from '@fixtures/renderer/ui/menuTesting';

installMenuTestHooks();
afterEach(cleanup);

it('lets modified navigation reach window shortcuts without selecting a row', () => {
  const keyDown = vi.fn();
  const toggle = vi.fn();
  render(
    <div onKeyDown={keyDown}>
      <ScreenGroupActions
        kind="audience"
        label="Audience"
        reason={undefined}
        outputReason={undefined}
        on={false}
        screens={[]}
        monitors={[]}
        add={vi.fn()}
        toggle={toggle}
      />
    </div>,
  );
  const button = screen.getAllByRole('button')[0];
  if (button === undefined) {
    throw new Error('Missing group action');
  }
  fireEvent.keyDown(button, {key: 'ArrowDown'});
  expect(keyDown).not.toHaveBeenCalled();
  fireEvent.keyDown(button, {key: 'ArrowDown', ctrlKey: true});
  fireEvent.keyDown(button, {key: 'ArrowUp', shiftKey: true});
  fireEvent.keyDown(button, {key: 'Home', metaKey: true});
  fireEvent.keyDown(button, {key: 'End', altKey: true});
  expect(keyDown).toHaveBeenCalledTimes(4);
  expect(toggle).not.toHaveBeenCalled();
});

it.each(['audience', 'stage'] as const)(
  'lists the grouped %s add menu rows and highlights each monitor in its thumbnail',
  kind => {
    const add = vi.fn();
    const settings = screensDocument();
    if (settings.name !== 'screens') throw new Error('Expected screens');
    render(
      <ScreenGroupActions
        kind={kind}
        label="화면"
        reason={undefined}
        outputReason={undefined}
        on={false}
        screens={settings.value.screens}
        monitors={wideMonitorArrangement}
        add={add}
        toggle={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', {name: '새 화면 화면'}));
    const menu = screen.getByRole('menu');
    for (const name of ['모니터', '창']) {
      expect(within(menu).getByRole('group', {name})).toBeDefined();
    }
    expect(
      [...menu.querySelectorAll('[role="menuitem"], [role="separator"]')].map(
        row =>
          row.getAttribute('role') === 'separator' ? '|' : row.textContent,
      ),
    ).toEqual([
      '모니터 1(3440×1440)',
      '모니터 2(1920×1080)  회중 화면',
      '새 창',
      '새 캡처 창',
    ]);
    for (const name of [
      '새 NDI',
      '새 자리 표시',
      ...(kind === 'audience' ? ['묶음…', '가장자리 합성…'] : []),
    ]) {
      expect(within(menu).queryByRole('menuitem', {name})).toBeNull();
    }
    expect(add).not.toHaveBeenCalled();
    const control = within(menu).getByRole('menuitem', {name: /모니터 1/});
    expect(
      control
        .querySelector('[data-selected="true"]')
        ?.getAttribute('data-monitor'),
    ).toBe('1');
    expect(control.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(control);
    expect(add).not.toHaveBeenCalled();
    const projector = within(menu).getByRole('menuitem', {name: /모니터 2/});
    const thumbnail = projector.querySelector('svg');
    expect(thumbnail?.getAttribute('aria-hidden')).toBe('true');
    expect(thumbnail?.querySelectorAll('rect')).toHaveLength(2);
    expect(
      thumbnail
        ?.querySelector('[data-selected="true"]')
        ?.getAttribute('data-monitor'),
    ).toBe('2');
    fireEvent.click(projector);
    expect(add).toHaveBeenCalledExactlyOnceWith(
      kind,
      'fullscreen',
      wideMonitorArrangement[1],
    );
  },
);

it.each(['Enter', ' '] as const)(
  'navigates enabled screen choices and selects with %s',
  key => {
    const add = vi.fn();
    const settings = screensDocument();
    if (settings.name !== 'screens') throw new Error('Expected screens');
    render(
      <ScreenGroupActions
        kind="audience"
        label="Audience"
        reason={undefined}
        outputReason={undefined}
        on={false}
        screens={settings.value.screens}
        monitors={wideMonitorArrangement}
        add={add}
        toggle={vi.fn()}
      />,
    );
    const trigger = screen.getByRole('button', {
      name: /Audience/,
      expanded: false,
    });
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu');
    const rows = within(menu).getAllByRole('menuitem');
    const active = (): string | null =>
      menu.getAttribute('aria-activedescendant');
    expect(document.activeElement).toBe(menu);
    expect(rows[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(active()).toBe(rows[1]?.id);
    fireEvent.keyDown(menu, {key: 'ArrowUp'});
    expect(active()).toBe(rows[3]?.id);
    fireEvent.keyDown(menu, {key: 'Home'});
    expect(active()).toBe(rows[1]?.id);
    fireEvent.keyDown(menu, {key: 'ArrowDown'});
    expect(active()).toBe(rows[2]?.id);
    fireEvent.keyDown(menu, {key: 'End'});
    expect(active()).toBe(rows[3]?.id);
    fireEvent.keyDown(menu, {key: 'Escape'});
    expect(document.activeElement).toBe(trigger);
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('menu'), {key});
    expect(add).toHaveBeenCalledExactlyOnceWith(
      'audience',
      'fullscreen',
      wideMonitorArrangement[1],
    );
  },
);
