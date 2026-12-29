import {expect, it, vi} from 'vitest';
import {
  mirrorNotesDocument,
  waitForNotesStyles,
} from '@renderer/app/slideNotes/notesDocument';

it('keeps the child styles and theme in step only until it closes', async () => {
  const source = document.implementation.createHTMLDocument();
  const target = document.implementation.createHTMLDocument();
  source.documentElement.setAttribute('data-theme', 'dark');
  const style = source.createElement('style');
  style.textContent = 'body { color: white; }';
  const link = source.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://example.org/panel.css';
  source.head.append(style, link, source.createElement('script'));
  const stop = mirrorNotesDocument(source, target);
  expect(target.documentElement.getAttribute('data-theme')).toBe('dark');
  expect(target.querySelector('link')?.href).toBe(link.href);
  expect(target.querySelector('script')).toBeNull();
  expect(target.querySelector('style')?.textContent).toBe(style.textContent);

  source.documentElement.removeAttribute('data-theme');
  source.documentElement.setAttribute('lang', 'ko');
  style.textContent = 'body { color: gray; }';
  link.remove();
  await Promise.resolve();
  expect(target.documentElement.hasAttribute('data-theme')).toBe(false);
  expect(target.documentElement.lang).toBe('ko');
  expect(target.querySelector('link')).toBeNull();
  expect(target.querySelector('style')?.textContent).toBe(style.textContent);
  stop();
  source.documentElement.lang = 'en';
  style.remove();
  await Promise.resolve();
  expect(target.documentElement.lang).toBe('ko');
  expect(target.querySelector('style')).not.toBeNull();
});

it.each([true, false])(
  'waits for styles and fonts unless the portal has closed (active: %s)',
  async active => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const child = frame.contentWindow;
    if (!child) throw new Error('Missing child document');
    const link = child.document.createElement('link');
    link.rel = 'stylesheet';
    child.document.head.append(link);
    Object.defineProperty(child.document, 'fonts', {
      value: {ready: Promise.resolve()},
    });
    const ready = vi.fn();
    const stop = waitForNotesStyles(child, ready);
    try {
      await Promise.resolve();
      expect(ready).not.toHaveBeenCalled();
      Object.defineProperty(link, 'sheet', {value: {}});
      link.dispatchEvent(new Event('load'));
      if (!active) stop();
      await Promise.resolve();
      expect(ready).toHaveBeenCalledTimes(active ? 1 : 0);
    } finally {
      stop();
      frame.remove();
    }
  },
);
