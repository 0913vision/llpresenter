import {readFileSync} from 'node:fs';
import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {
  ScreenTargetsRow,
  screenTargetsOrAll,
} from '@renderer/features/tools/ScreenTargetsRow';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';

const screens = [
  {id: 'main', name: '회중 화면'},
  {id: 'stage', name: '무대 화면'},
  {id: 'broadcast', name: '방송 화면'},
];

describe('ScreenTargetsRow', () => {
  it('shows individual screens and updates the selected list', () => {
    const onChange = vi.fn();
    const row = (targets: readonly string[] | 'all') => (
      <ScreenTargetsRow
        screens={screens}
        targets={targets}
        onChange={onChange}
      />
    );
    const view = render(row([]));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(screen.getByText('화면을 하나 이상 선택하십시오.')).toBeDefined();
    fireEvent.click(screen.getByRole('checkbox', {name: '회중 화면'}));
    expect(onChange).toHaveBeenLastCalledWith(['main']);
    view.rerender(row('all'));
    for (const box of boxes) {
      expect(box.getAttribute('aria-checked')).toBe('true');
    }
    fireEvent.click(screen.getByRole('checkbox', {name: '무대 화면'}));
    expect(onChange).toHaveBeenLastCalledWith(['main', 'broadcast']);
  });

  it('stores complete selections as all and subsets as lists', () => {
    expect(screenTargetsOrAll(['main', 'stage', 'broadcast'], screens)).toBe(
      'all',
    );
    expect(screenTargetsOrAll(['main'], screens)).toEqual(['main']);
    expect(screenTargetsOrAll([], [])).toEqual([]);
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
