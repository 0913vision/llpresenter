import {deepEqual, equal} from 'node:assert/strict';
import {isAbsolute} from 'node:path';
import {app, BrowserWindow} from 'electron';
import {PresenterPage} from '@main/outputs/presenter/presenterPage';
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

async function checkPage(): Promise<void> {
  deadline.checking();
  const subject = new PresenterPage(
    {
      id: 'main',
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
  await win.loadURL('data:text/html,<body style="background:red">');
  let refitted = false;
  contents.on('paint', (_event, _dirty, image) => {
    const size = image.getSize();
    if (size.width !== expected.width || size.height !== expected.height) {
      console.log('Waiting for fitted paint', size);
      return;
    }
    if (refitted) {
      console.log('presenter page size passed');
      finish();
      return;
    }
    refitted = true;
    win.setBounds({x: -8, y: -8, width: 1936, height: 1096});
    checkFit(subject, win);
    contents.invalidate();
  });
  contents.invalidate();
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
  void app.whenReady().then(checkPage).catch(finish);
}
