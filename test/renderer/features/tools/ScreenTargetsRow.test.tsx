import {readFileSync} from 'node:fs';
import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {ScreenTargetsRow} from '@renderer/features/tools/ScreenTargetsRow';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';

const screens = [
  {id: 'main', name: '회중 화면'},
  {id: 'stage', name: '무대 화면'},
  {id: 'broadcast', name: '방송 화면'},
];

describe('ScreenTargetsRow', () => {
  it('keeps the all selection and explicit screen lists distinct', () => {
    const onChange = vi.fn();
    const row = (targets: readonly string[] | 'all') => (
      <ScreenTargetsRow
        screens={screens}
        targets={targets}
        onChange={onChange}
      />
    );
    const view = render(row([]));
    const warning = '화면을 하나 이상 선택하십시오.';
    expect(screen.getByText(warning)).toBeDefined();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(4);
    const all = screen.getByRole('checkbox', {name: '모든 화면'});
    expect(boxes[0]).toBe(all);
    fireEvent.click(all);
    expect(onChange).toHaveBeenLastCalledWith('all');
    view.rerender(row('all'));
    expect(screen.queryByText(warning)).toBeNull();
    for (const box of boxes) {
      expect(box.getAttribute('aria-checked')).toBe('true');
    }
    const stage = screen.getByRole('checkbox', {name: '무대 화면'});
    fireEvent.click(stage);
    expect(onChange).toHaveBeenLastCalledWith(['main', 'broadcast']);
    view.rerender(row(['main', 'broadcast']));
    expect(all.getAttribute('aria-checked')).toBe('false');
    expect(stage.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.click(stage);
    expect(onChange).toHaveBeenLastCalledWith(['main', 'broadcast', 'stage']);
    view.rerender(row(['main', 'broadcast', 'stage']));
    expect(all.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(all);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('offers only individual screens for graphics', () => {
    const onChange = vi.fn();
    render(
      <ScreenTargetsRow
        screens={screens}
        targets={[]}
        all={false}
        onChange={onChange}
      />,
    );
    expect(screen.queryByRole('checkbox', {name: '모든 화면'})).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', {name: '회중 화면'}));
    expect(onChange).toHaveBeenCalledWith(['main']);
  });

  it('leaves twice the checkbox label gap between screen choices', () => {
    const property = readFileSync(
      'src/renderer/src/ui/panels/PropertyRow.module.css',
      'utf8',
    );
    const targets = readFileSync(
      'src/renderer/src/features/tools/ScreenTargetsRow.module.css',
      'utf8',
    );
    expect(property).toMatch(/\.checkLabel\s*\{[^}]*gap: var\(--space-10\)/);
    expect(targets).toMatch(/\.targets\s*\{[^}]*gap: var\(--space-20\)/);
  });

  it('uses the same row style as the other window fields', () => {
    render(
      <Properties placement="window">
        <PropertyRow label="이름" alignTop>
          {() => <input />}
        </PropertyRow>
        <ScreenTargetsRow screens={[]} targets="all" onChange={vi.fn()} />
      </Properties>,
    );
    const nameRow = screen.getByText('이름').parentElement;
    const targetsRow = screen.getByText('보낼 화면').parentElement;
    expect(targetsRow?.className).toBe(nameRow?.className);
    expect(targetsRow?.style.getPropertyValue('--property-label-width')).toBe(
      '',
    );
  });
});
