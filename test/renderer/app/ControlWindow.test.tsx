import {readFileSync} from 'node:fs';
import {act, render} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {ControlWindow} from '@renderer/app/ControlWindow';
import styles from '@renderer/app/App.module.css';
import tiles from '@renderer/ui/tiles/SlideThumbnail.module.css';

afterEach(() => {
  delete window.llp;
  vi.restoreAllMocks();
});

it('waits for native show even when the hidden first paint reports a visible document', async () => {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('visible');
  const stop = vi.fn();
  let show = (): void => {
    throw new Error('Missing show listener');
  };
  window.llp = mockLlpApi({
    window: {
      onShown: listener => {
        show = () => listener(true);
        return stop;
      },
    },
  });
  const {container, unmount} = render(
    <ControlWindow size="wide">
      <main />
    </ControlWindow>,
  );
  const root = container.querySelector('[data-window-active]');
  const state = () => root?.getAttribute('data-window-active');
  expect(state()).toBe('true');
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  expect(state()).toBe('true');
  await act(async () => {
    show();
  });
  expect(state()).toBe('false');
  visibility.mockReturnValue('hidden');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(state()).toBe('true');
  visibility.mockReturnValue('visible');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(state()).toBe('false');
  focused.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(state()).toBe('true');
  unmount();
  expect(stop).toHaveBeenCalledOnce();
});

it('dims only the shell and ordinary tiles and keeps pictures and live marks outside filters', () => {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const css = readFileSync(
    'src/renderer/src/app/App.module.css',
    'utf8',
  ).replaceAll('.app', `.${styles.app ?? 'app'}`);
  const gridCss = readFileSync(
    'src/renderer/src/ui/tiles/SlideThumbnail.module.css',
    'utf8',
  )
    .replaceAll('.grid', `.${tiles.grid ?? 'grid'}`)
    .replaceAll('.thumb', `.${tiles.thumb ?? 'thumb'}`);
  const {container} = render(
    <>
      <style>{css}</style>
      <style>{gridCss}</style>
      <ControlWindow size="wide">
        <div data-window-menu-bar />
        <header data-workspace-toolbar />
        <main>
          <section data-resize-panel="show.order">
            <div role="option">
              <span data-live-badge>LIVE</span>
            </div>
          </section>
          <section data-resize-panel="show.preview">
            <div data-preview-picture />
          </section>
          <div className={tiles.grid}>
            <button className={tiles.thumb} data-live-slide />
            <button className={tiles.thumb} data-ordinary />
          </div>
        </main>
        <footer />
      </ControlWindow>
    </>,
  );
  const root = container.querySelector('[data-window-active]');
  const main = container.querySelector('main');
  if (!root || !main) throw new Error('Missing control window');
  const brightness = 'brightness(var(--inactive-dim))';
  const shell = root.querySelectorAll(
    '[data-window-menu-bar], [data-workspace-toolbar], footer',
  );
  const protectedParts = root.querySelectorAll(
    '[data-preview-picture], [data-live-badge], [data-live-slide]',
  );
  const checkActive = () => {
    expect(getComputedStyle(root).getPropertyValue('--selection')).toBe('');
    expect(getComputedStyle(main).getPropertyValue('--ll-tile-filter')).toBe(
      '',
    );
    for (const bar of shell) {
      expect(getComputedStyle(bar).filter).toBe('none');
    }
  };
  checkActive();
  focused.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  expect(shell).toHaveLength(3);
  for (const bar of shell) {
    expect(getComputedStyle(bar).filter).toBe(brightness);
  }
  expect(getComputedStyle(main).getPropertyValue('--ll-tile-filter')).toBe(
    brightness,
  );
  expect(getComputedStyle(main).getPropertyValue('--bg-panel')).toContain(
    'var(--inactive-dim)',
  );
  const ordinary = root.querySelector('[data-ordinary]');
  if (!ordinary) throw new Error('Missing ordinary tile');
  expect(getComputedStyle(ordinary).filter).toBe('var(--ll-tile-filter, none)');
  expect(protectedParts).toHaveLength(3);
  for (const part of protectedParts) {
    for (let node: Element | null = part; node; node = node.parentElement) {
      expect(getComputedStyle(node).filter).toBe('none');
    }
  }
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

it('uses the same 75% brightness in the design system and the renderer', () => {
  for (const file of [
    'design/system/project/tokens.css',
    'src/renderer/src/styles/tokens.css',
  ]) {
    const css = readFileSync(file, 'utf8');
    expect(css).toContain('--inactive-dim: 75%;');
    expect(css).not.toContain('inactive-frame');
  }
});
