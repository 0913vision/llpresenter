import {expect, it} from 'vitest';
import {cssGradientAngle} from '@renderer/rendering/theme/gradientAngle';

it.each([
  [0, 90, 'left to right'],
  [90, 180, 'top to bottom'],
  [180, 270, 'right to left'],
  [270, 0, 'bottom to top'],
  [135, 225, 'from the top right to the bottom left'],
])('draws the PowerPoint angle %i as the CSS angle %i (%s)', (angle, css) => {
  expect(cssGradientAngle(angle)).toBe(css);
});
