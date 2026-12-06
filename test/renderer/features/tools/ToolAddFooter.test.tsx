import {cleanup, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {ToolAddFooter} from '@renderer/features/tools/ToolAddFooter';

afterEach(cleanup);

it('takes Tab focus and activates with Enter, Space, and mouse release', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(<ToolAddFooter label="새 메시지" onClick={onClick} />);
  const add = screen.getByRole('button', {name: '새 메시지'});

  await user.tab();
  expect(document.activeElement).toBe(add);
  await user.keyboard('{Enter}');
  expect(onClick).toHaveBeenCalledTimes(1);
  await user.keyboard(' ');
  expect(onClick).toHaveBeenCalledTimes(2);
  await user.pointer({target: add, keys: '[MouseLeft>]'});
  expect(onClick).toHaveBeenCalledTimes(2);
  await user.pointer({target: add, keys: '[/MouseLeft]'});
  expect(onClick).toHaveBeenCalledTimes(3);
});

it('ignores keyboard and pointer activation when unavailable', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(<ToolAddFooter label="새 메시지" disabled onClick={onClick} />);
  const add = screen.getByRole('button', {name: '새 메시지'});

  await user.tab();
  expect(document.activeElement).toBe(add);
  await user.keyboard('{Enter} ');
  await user.click(add);
  expect(onClick).not.toHaveBeenCalled();
});
