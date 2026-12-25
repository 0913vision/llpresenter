import {readFileSync} from 'node:fs';
import {act, render} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ControlWindow} from '@renderer/app/ControlWindow';
import styles from '@renderer/app/App.module.css';

afterEach(() => {
  vi.restoreAllMocks();
});

it('shows the click-through frame and quiet keyboard colours only while another window has focus', () => {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const css = readFileSync('src/renderer/src/app/App.module.css', 'utf8')
    .replaceAll('.app', `.${styles.app ?? 'app'}`)
    .replaceAll('.frame', `.${styles.frame ?? 'frame'}`);
  const {container} = render(
    <>
      <style>{css}</style>
      <ControlWindow size="wide">
        <main />
      </ControlWindow>
    </>,
  );
  const root = container.querySelector('[data-window-active]');
  if (!(root instanceof HTMLElement)) throw new Error('Missing control window');
  const frame = () => root.querySelector('[aria-hidden="true"]');
  const checkActive = () => {
    expect(root.dataset['windowActive']).toBe('true');
    expect(frame()).toBeNull();
    expect(getComputedStyle(root).getPropertyValue('--selection')).toBe('');
  };
  checkActive();
  focused.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  expect(root.dataset['windowActive']).toBe('false');
  const border = frame();
  if (!border) throw new Error('Missing inactive frame');
  expect(getComputedStyle(border).pointerEvents).toBe('none');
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
