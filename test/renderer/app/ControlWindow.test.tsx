import {readFileSync} from 'node:fs';
import {act, render} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ControlWindow} from '@renderer/app/ControlWindow';
import styles from '@renderer/app/App.module.css';

afterEach(() => {
  vi.restoreAllMocks();
});

it('dims the control window with quiet keyboard colours only while another window has focus', () => {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const css = readFileSync(
    'src/renderer/src/app/App.module.css',
    'utf8',
  ).replaceAll('.app', `.${styles.app ?? 'app'}`);
  const {container} = render(
    <>
      <style>{css}</style>
      <ControlWindow size="wide">
        <main>
          <div data-preview-picture>
            <canvas />
          </div>
          <div data-preview-picture>
            <canvas />
          </div>
          <div data-preview-picture>
            <canvas />
          </div>
          <div data-show-slide-grid>
            <button role="option" data-state="live warning" data-live-slide>
              <span />
            </button>
            <button role="option" data-state="warning" />
          </div>
          <div role="option" data-state="live">
            <span data-live-badge />
            <span data-row-title />
          </div>
        </main>
      </ControlWindow>
    </>,
  );
  const root = container.querySelector('[data-window-active]');
  if (!(root instanceof HTMLElement)) throw new Error('Missing control window');
  const dimmed = () =>
    Array.from(root.querySelectorAll('main *')).filter(
      element =>
        getComputedStyle(element).filter === 'brightness(var(--inactive-dim))',
    );
  const checkActive = () => {
    expect(root.dataset['windowActive']).toBe('true');
    expect(dimmed()).toEqual([]);
    expect(getComputedStyle(root).getPropertyValue('--selection')).toBe('');
  };
  checkActive();
  focused.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  expect(root.dataset['windowActive']).toBe('false');
  expect(dimmed()).toEqual([
    root.querySelector('[data-state="warning"]'),
    root.querySelector('[data-row-title]'),
  ]);
  const quiet = getComputedStyle(root);
  expect(quiet.getPropertyValue('--selection')).toBe(
    'var(--inactive-selection)',
  );
  expect(quiet.getPropertyValue('--focus')).toBe('var(--inactive-focus)');
  expect(quiet.getPropertyValue('--picture-caret')).toBe(
    'var(--inactive-caret)',
  );
  expect(quiet.getPropertyValue('--ring-thumb-live')).toBe('');
  expect(quiet.getPropertyValue('--live')).toBe('');
  focused.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  checkActive();
});
