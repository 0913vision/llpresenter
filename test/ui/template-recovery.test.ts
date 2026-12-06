import {lyricsSlide} from '@fixtures/core/slides';
import {MAIN_SCREEN} from '@fixtures/core/screenIds';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it} from 'vitest';
import {offscreenApp} from './electron-app';

const SERVICE = '55000000-0000-4000-8000-000000000001';
const SONG = '55000000-0000-4000-8000-000000000002';
const ITEM = '55000000-0000-4000-8000-000000000003';
const WAIT = 30_000;

it(
  'toggles standby with F1 and recovers restored live output after a forced exit',
  {timeout: 240_000},
  async () => {
    const app = await offscreenApp();
    const root = join(app.data, 'LoveLight');
    await mkdir(join(root, 'Songs'), {recursive: true});
    await mkdir(join(root, 'Services'), {recursive: true});
    await writeFile(
      join(app.data, 'app.json'),
      JSON.stringify({
        format: 'llapp',
        schemaVersion: 1,
        lastServiceId: SERVICE,
      }),
      'utf8',
    );
    await writeFile(
      join(root, 'Songs', `${SONG}.llsong`),
      JSON.stringify({
        format: 'llsong',
        schemaVersion: 1,
        id: SONG,
        title: '창작 복구 곡',
        slides: [lyricsSlide(1, ['새로 만든 점검 문장'], {label: '1절'})],
      }),
      'utf8',
    );
    await writeFile(
      join(root, 'Services', `${SERVICE}.llservice`),
      JSON.stringify({
        format: 'llservice',
        schemaVersion: 1,
        id: SERVICE,
        name: '복구 점검 예배',

        order: [
          {
            id: ITEM,
            kind: 'song',
            name: '창작 복구 곡',
            song: SONG,
            slides: [lyricsSlide(1, ['새로 만든 점검 문장'], {label: '1절'})],
          },
        ],
      }),
      'utf8',
    );

    let page = await app.start();
    const order = page.getByRole('listbox', {name: '예배 순서'});
    await order.getByRole('option', {name: '창작 복구 곡'}).click();
    await page
      .getByRole('listbox', {name: '슬라이드'})
      .getByRole('option')
      .first()
      .click();
    await expect
      .poll(
        () =>
          page.evaluate<boolean>(
            'window.llp.live.get().then(live => live.layers.slide !== null)',
          ),
        {timeout: WAIT},
      )
      .toBe(true);
    await page.evaluate(
      `window.llp.live.send({type: 'output.set', screenId: '${MAIN_SCREEN}', on: true})`,
    );
    await expect
      .poll(
        () =>
          page.evaluate<boolean>(
            `window.llp.live.get().then(live => live.outputs['${MAIN_SCREEN}'] === true)`,
          ),
        {timeout: WAIT},
      )
      .toBe(true);
    const record = join(app.data, 'recovery', 'live.json');
    const itemId = await page.evaluate<string>(
      'window.llp.live.get().then(live => live.layers.slide.itemId)',
    );
    const liveSlideItem = () =>
      page.evaluate<string | null>(
        'window.llp.live.get().then(live => live.layers.slide?.itemId ?? null)',
      );
    await page.keyboard.press('F1');
    await expect.poll(liveSlideItem, {timeout: WAIT}).toBeNull();
    await page.keyboard.press('F1');
    await expect.poll(liveSlideItem, {timeout: WAIT}).toBe(itemId);
    await expect
      .poll(
        async () => {
          try {
            return (await readFile(record, 'utf8')).includes(itemId);
          } catch {
            return false;
          }
        },
        {timeout: WAIT},
      )
      .toBe(true);
    await app.crash();
    page = await app.start();
    const recovery = page.getByRole('alertdialog', {
      name: '끊긴 곳부터 이어서 하시겠습니까?',
    });
    await recovery.getByRole('button', {name: '이어서 하기'}).click();
    await expect
      .poll(
        () =>
          page.evaluate<string | null>(
            'window.llp.service.get().then(service => service?.id ?? null)',
          ),
        {timeout: WAIT},
      )
      .toBe(SERVICE);
    await expect.poll(liveSlideItem, {timeout: WAIT}).toBe(itemId);
    await expect
      .poll(
        () =>
          page
            .getByRole('listbox', {name: '예배 순서'})
            .getByRole('option', {name: '창작 복구 곡'})
            .count(),
        {timeout: WAIT},
      )
      .toBe(1);
  },
);
