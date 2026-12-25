import {expect, it} from 'vitest';
import {offscreenApp} from './electron-app';

it(
  'applies only a recognized inactive draft and restores it on focus',
  {timeout: 240_000},
  async () => {
    const app = await offscreenApp();
    const page = await app.start();
    for (const draft of ['none', 'invalid', 'a', 'b', 'c']) {
      await page.evaluate(value => {
        if (value === 'none') localStorage.removeItem('llpInactiveDraft');
        else localStorage.setItem('llpInactiveDraft', value);
      }, draft);
      await page.reload();
      const root = page.locator('[data-size][data-window-active]');
      await root.waitFor();
      expect(await root.getAttribute('data-inactive-draft')).toBe(
        draft === 'invalid' || draft === 'none' ? null : draft,
      );
      await page.evaluate(() => {
        Object.defineProperty(document, 'hasFocus', {
          configurable: true,
          value: () => false,
        });
        window.dispatchEvent(new Event('blur'));
      });
      await expect
        .poll(() => root.getAttribute('data-window-active'))
        .toBe('false');
      const inactive = await root.evaluate(element => ({
        selection: getComputedStyle(element)
          .getPropertyValue('--selection')
          .trim(),
        live: getComputedStyle(element).getPropertyValue('--live').trim(),
        strip: getComputedStyle(element, '::after').content,
      }));
      expect(inactive.selection).toBe(
        draft === 'b' || draft === 'c' ? '#333333' : '#1f4170',
      );
      expect(inactive.live).toBe('#d2343a');
      expect(inactive.strip).toBe(draft === 'c' ? '""' : 'none');
      await page.evaluate(() => {
        Object.defineProperty(document, 'hasFocus', {
          configurable: true,
          value: () => true,
        });
        window.dispatchEvent(new Event('focus'));
      });
      await expect
        .poll(() => root.getAttribute('data-window-active'))
        .toBe('true');
      expect(
        await root.evaluate(element =>
          getComputedStyle(element).getPropertyValue('--selection').trim(),
        ),
      ).toBe('#1f4170');
    }
  },
);
