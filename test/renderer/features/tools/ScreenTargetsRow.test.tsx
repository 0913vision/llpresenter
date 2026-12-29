import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {ScreenTargetsRow} from '@renderer/features/tools/ScreenTargetsRow';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';

describe('ScreenTargetsRow', () => {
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
