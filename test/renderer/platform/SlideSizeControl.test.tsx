import {render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {SlideSizeControl} from '@renderer/platform/SlideSizeControl';
import {showGridScale} from '@renderer/platform/thumbnailScale';

afterEach(() => {
  delete window.llp;
  showGridScale.seed({});
});

it('commits four columns as a percentage and keeps it after a width change', async () => {
  const user = userEvent.setup();
  const setLayout = vi.fn();
  window.llp = mockLlpApi({ui: {setLayout}});
  const {rerender} = render(<SlideSizeControl grid={{width: 1020, gap: 12}} />);

  const button = screen.getByRole('button', {name: '맞춤'});
  await user.click(button);
  const menu = screen.getByRole('menu', {name: '맞춤'});
  expect(within(menu).getAllByRole('menuitem')).toHaveLength(4);
  await user.click(within(menu).getByRole('menuitem', {name: '가로 4칸'}));
  expect(setLayout).toHaveBeenCalledExactlyOnceWith({
    sizeClass: 'normal',
    thumbnailScalePercent: 102,
  });
  const field = screen.getByRole('spinbutton', {name: '슬라이드 크기 백분율'});
  const slider = screen.getByRole('slider', {name: '슬라이드 크기'});
  expect(field).toHaveProperty('value', '102%');
  expect(slider).toHaveProperty('value', '102');

  rerender(<SlideSizeControl grid={{width: 600, gap: 12}} />);
  expect(field).toHaveProperty('value', '102%');
  expect(slider).toHaveProperty('value', '102');
  expect(setLayout).toHaveBeenCalledTimes(1);
  await user.click(button);
  const unavailable = screen.getByRole('menuitem', {name: '가로 5칸'});
  expect(unavailable.getAttribute('aria-disabled')).toBe('true');
  await user.click(unavailable);
  expect(setLayout).toHaveBeenCalledTimes(1);
});
