import {expect, it} from 'vitest';
import {offscreenApp} from './electron-app';

const REPLAY_NAME = '라이브 스트림 종료 후 다시보기 일부 공개';
const WAIT = 30_000;

it(
  'aligns a property checkbox with value controls and with the first line of a wrapped name',
  {timeout: 180_000},
  async () => {
    const app = await offscreenApp();
    const control = await app.start();
    await control.evaluate(`window.llp.window.openPreferences('youtube')`);
    const findSettings = () =>
      app
        .electron()
        .windows()
        .find(page => page.url().includes('window=settings'));
    await expect
      .poll(() => findSettings() !== undefined, {timeout: WAIT})
      .toBe(true);
    const settings = findSettings();
    if (settings === undefined) throw new Error('Preferences window missing');

    const checkbox = settings.getByRole('checkbox', {name: REPLAY_NAME});
    const value = settings.getByRole('button', {
      name: '지연 시간',
      exact: true,
    });
    await checkbox.waitFor({timeout: WAIT});
    await settings.evaluate(`document.fonts.ready.then(() => true)`);
    const box = await checkbox.boundingBox();
    const valueBox = await value.boundingBox();
    if (box === null || valueBox === null) {
      throw new Error('Property control missing');
    }
    expect(box.x).toBe(valueBox.x);

    const name = settings.getByText(REPLAY_NAME, {exact: true});
    const wide = await name.boundingBox();
    const wrapped = await name.evaluate(element => {
      const label = element.closest('label');
      const checkbox = label?.querySelector('[role="checkbox"]');
      const control = label?.parentElement;
      if (!control || !checkbox) throw new Error('Checkbox label missing');
      control.style.maxWidth = '160px';
      const nameBounds = element.getBoundingClientRect();
      const boxBounds = checkbox.getBoundingClientRect();
      return {
        height: nameBounds.height,
        lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
        offset: boxBounds.top - nameBounds.top,
        boxHeight: boxBounds.height,
        gap: nameBounds.left - boxBounds.right,
      };
    });
    expect(wide?.height).toBe(wrapped.lineHeight);
    expect(wrapped.height).toBeGreaterThan(wrapped.lineHeight);
    expect(wrapped.offset).toBeCloseTo(
      (wrapped.lineHeight - wrapped.boxHeight) / 2,
    );
    expect(wrapped.gap).toBeCloseTo(10);
  },
);
