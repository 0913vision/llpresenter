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

it('checks the chosen fit and returns to fixed size when the operator types its percentage', async () => {
  const user = userEvent.setup();
  const setLayout = vi.fn();
  window.llp = mockLlpApi({ui: {setLayout}});
  showGridScale.seed({});
  showGridScale.measure('normal', 84);
  render(<SlideSizeControl sizeClass="normal" />);

  const button = screen.getByRole('button', {name: '맞춤'});
  await user.click(button);
  const menu = screen.getByRole('menu', {name: '맞춤'});
  expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(4);
  await user.click(within(menu).getByRole('menuitemradio', {name: '가로 5칸'}));
  expect(setLayout).toHaveBeenLastCalledWith({
    sizeClass: 'normal',
    thumbnailFitColumns: 5,
  });
  await user.click(button);
  expect(
    screen.getByRole('menuitemradio', {name: '가로 5칸', checked: true}),
  ).toBeTruthy();
  await user.keyboard('{Escape}');
  const field = screen.getByRole('spinbutton', {name: '슬라이드 크기 백분율'});
  expect(field).toHaveProperty('value', '84%');
  await user.clear(field);
  await user.type(field, '84{Enter}');
  expect(setLayout).toHaveBeenLastCalledWith({
    sizeClass: 'normal',
    thumbnailFitColumns: null,
    thumbnailScalePercent: 84,
  });
  expect(button.getAttribute('aria-pressed')).toBe('false');
});
