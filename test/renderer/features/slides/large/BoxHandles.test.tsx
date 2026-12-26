import {render} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {BoxHandles} from '@renderer/features/slides/large/BoxHandles';

const frame = {x: 100, y: 120, w: 1600, h: 400};

it('outlines the empty theme box when the slide opens directly in typing mode', () => {
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  bounds.mockImplementation(function (this: HTMLElement) {
    return this.matches('[data-theme-canvas]')
      ? new DOMRect(30, 40, 960, 540)
      : new DOMRect(10, 20, 1000, 600);
  });
  try {
    const {container} = render(
      <div>
        <div data-theme-canvas />
        <BoxHandles frame={frame} handles typing />
      </div>,
    );
    const outline = container.querySelector<HTMLElement>(
      '[data-slide-box-selection]',
    );
    expect(outline?.hidden).toBe(false);
    expect(outline?.style).toMatchObject({
      left: '70px',
      top: '80px',
      width: '800px',
      height: '200px',
    });
    expect(outline?.querySelectorAll('[data-box-handle]')).toHaveLength(8);
  } finally {
    bounds.mockRestore();
  }
});

it.each([
  {...frame, w: 0},
  {...frame, h: 0},
])('omits the outline and handles for a collapsed box', collapsed => {
  const {container} = render(<BoxHandles frame={collapsed} handles typing />);
  expect(container.childElementCount).toBe(0);
});

it('hides the selection while the canvas has no visible area', () => {
  const {container} = render(
    <div>
      <div data-theme-canvas />
      <BoxHandles frame={frame} handles typing />
    </div>,
  );
  expect(
    container
      .querySelector('[data-slide-box-selection]')
      ?.hasAttribute('hidden'),
  ).toBe(true);
});
