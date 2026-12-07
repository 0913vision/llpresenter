import {fireEvent, render, screen, within} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {hoverForTooltip} from '@fixtures/renderer/ui/tooltipTesting';
import {CanvasAlignment} from '@renderer/ui/canvas/CanvasAlignment';

it('shows the action or the selection requirement as its tooltip', async () => {
  const align = vi.fn();
  const view = render(<CanvasAlignment count={0} onAlign={align} />);
  const group = within(screen.getByRole('group', {name: '정렬'}));
  expect(group.getAllByRole('button')).toHaveLength(8);
  const left = group.getByRole('button', {name: '왼쪽 맞춤'});
  const spacing = group.getByRole('button', {name: '가로 간격을 동일하게'});
  expect(left.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(left);
  expect(align).not.toHaveBeenCalled();
  expect((await hoverForTooltip(left))?.textContent).toBe(
    '선택한 개체가 없습니다',
  );
  view.rerender(<CanvasAlignment count={2} onAlign={align} />);
  expect(left.getAttribute('aria-disabled')).toBeNull();
  expect(spacing.getAttribute('aria-disabled')).toBe('true');
  expect((await hoverForTooltip(spacing))?.textContent).toBe(
    '개체를 세 개 이상 선택하십시오',
  );
  view.rerender(<CanvasAlignment count={3} onAlign={align} />);
  expect(spacing.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(spacing);
  expect(align).toHaveBeenCalledExactlyOnceWith('distributeX');
});
