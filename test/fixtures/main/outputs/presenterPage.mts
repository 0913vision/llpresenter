import {deepEqual, equal} from 'node:assert/strict';
import {isAbsolute} from 'node:path';
import {app, BrowserWindow, ipcMain} from 'electron';
import {MAIN_SCREEN} from '@fixtures/core/screenIds';
import type {FrameReadyReport} from '@core/schema/app/ipcPayloads';
import {
  PresenterPage,
  presenterPageReady,
} from '@main/outputs/presenter/presenterPage';
import {watchPixelFixture} from '../windows/pixelFixtureLifecycle.mts';

const expected = {width: 1920, height: 1080};
const bounds = {x: 0, y: 0, ...expected};
const deadline = watchPixelFixture(phase => finish(new Error(phase)));
let page: PresenterPage | undefined;

function finish(error?: unknown): void {
  deadline.dispose();
  if (error !== undefined) console.error(error);
  page?.destroy();
  app.exit(error === undefined ? 0 : 1);
}

function checkFit(subject: PresenterPage, win: BrowserWindow): void {
  deepEqual(subject.fit(bounds, 60), expected);
  deepEqual(subject.windowSize(), expected);
  deepEqual(subject.contentSize(), expected);
  equal(win.isVisible(), false);
  equal(win.isResizable(), false);
  equal(win.isMaximizable(), false);
  equal(win.isMinimizable(), false);
  equal(win.isFullScreenable(), false);
}

async function checkPage(replacement = false): Promise<void> {
  deadline.checking();
  const subject = new PresenterPage(
    {
      id: MAIN_SCREEN,
      name: 'Main',
      kind: 'audience',
      method: 'fullscreen',
      display: null,
      onDisconnect: 'window',
    },
    {
      name: () => 'Main',
      playbackProblems: undefined,
      offscreen: {useSharedTexture: false, deviceScaleFactor: 1},
      events: {onRendererGone: finish, onCloseRequested: () => undefined},
    },
  );
  page = subject;
  const contents = subject.contents();
  const win = contents && BrowserWindow.fromWebContents(contents);
  if (!win) throw new Error('Missing presenter window');
  checkFit(subject, win);
  if (replacement) {
    subject.waitForLivePicture();
    ipcMain.handle('fixture-ready', (event, report: FrameReadyReport) =>
      presenterPageReady(
        event.sender,
        report.ready && report.version === 1,
        true,
      ),
    );
  }
  let refitted = false;
  const painted = (
    _event: Electron.Event,
    _dirty: Electron.Rectangle,
    image: Electron.NativeImage,
  ): void => {
    const size = image.getSize();
    if (size.width !== expected.width || size.height !== expected.height) {
      console.log('Waiting for fitted paint', size);
      return;
    }
    if (replacement) {
      if (!subject.canPresent()) return;
      const pixels = image.toBitmap();
      equal(
        pixels.some((value, index) => index % 4 !== 3 && value > 180),
        true,
        'The first accepted paint must contain the still slide',
      );
      console.log('still slide recovered');
      finish();
      return;
    }
    if (refitted) {
      console.log('presenter page size passed');
      contents.removeListener('paint', painted);
      subject.destroy();
      void checkPage(true).catch(finish);
      return;
    }
    refitted = true;
    win.setBounds({x: -8, y: -8, width: 1936, height: 1096});
    checkFit(subject, win);
    contents.invalidate();
  };
  if (!replacement) {
    await win.loadURL('data:text/html,<body style="background:red">');
  }
  contents.on('paint', painted);
  if (replacement) subject.load(finish);
  else contents.invalidate();
}

process.on('uncaughtException', finish);
process.on('unhandledRejection', finish);
app.on('window-all-closed', () => undefined);
const [userData] = process.argv.slice(2);
if (
  process.platform !== 'win32' ||
  process.env['GITHUB_ACTIONS'] !== 'true' ||
  process.env['RUNNER_OS'] !== 'Windows' ||
  process.env['LLP_PRESENTER_PAGE_CI'] !== '1' ||
  userData === undefined ||
  !isAbsolute(userData)
) {
  finish(new Error('Presenter page checks run only on GitHub Windows'));
} else {
  app.setPath('userData', userData);
  void app
    .whenReady()
    .then(() => checkPage())
    .catch(finish);
}
