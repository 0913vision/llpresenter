import '@renderer/styles/base.css';
import {StrictMode, type ComponentType} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {startLiveSync} from '@renderer/session/live';
import {startOpenServiceSync} from '@renderer/session/service/openService';
import {startServiceSync} from '@renderer/session/show/show';
import {seedSlideColumns} from '@renderer/features/slides/rows/slideColumns';
import {seedCanvasGrid} from '@renderer/platform/canvasGrid';
import {seedSlideSurfaceView} from '@renderer/features/slides/rows/SlideSurfaceView';
import {
  renameDraftLabel,
  startSongDraftSync,
} from '@renderer/features/songs/draft';
import {startMediaSync} from '@renderer/platform/documents/media';
import {startThemesSync} from '@renderer/platform/documents/themes';
import {
  seedThumbnailScale,
  detailsScale,
} from '@renderer/platform/thumbnailScale';
import {seedPreview} from '@renderer/session/show/preview';
import {seedShowToolTab} from '@renderer/features/tools/showToolTab';
import {
  createColumnWidthStore,
  loadUiState,
} from '@renderer/app/shell/columns/loadColumnWidthStore';
import {App} from './App';
import {ControlSession} from './controlSession';
import {startRemoteControl} from './remoteControl';
import {logUncaughtErrors} from './uncaughtErrors';
import {installWindowTabCycle} from './useWindowKeyboard';

const root = document.getElementById('root');

const controls = localStorage.getItem('llp.draft.controls');
if (controls === 'a' || controls === 'b' || controls === 'c') {
  document.documentElement.classList.add(`draft-controls-${controls}`);
}

interface WindowPageProps {
  readonly session: ControlSession;
  readonly closeFlush: ControlSession['closeFlush'];
}

interface WindowPage {
  readonly title: string;
  readonly load: () => Promise<ComponentType<WindowPageProps>>;
}

const WINDOW_PAGES: Readonly<Record<string, WindowPage>> = {
  settings: {
    title: '환경설정',
    load: async () => (await import('./SettingsWindow')).SettingsWindow,
  },
};

async function startStandaloneWindow(
  container: HTMLElement,
  {
    title,
    load,
    stop,
  }: {
    readonly title: string;
    readonly load: () => Promise<ComponentType>;
    readonly stop?: () => void;
  },
): Promise<void> {
  document.title = title;
  const stopLogging = logUncaughtErrors(window.llp, `${title} window`);
  const lifecycle: {stopped: boolean; root?: Root} = {stopped: false};
  window.addEventListener(
    'pagehide',
    () => {
      lifecycle.stopped = true;
      lifecycle.root?.unmount();
      stop?.();
      stopLogging();
    },
    {once: true},
  );
  const Page = await load();
  if (lifecycle.stopped) return;
  lifecycle.root = createRoot(container);
  lifecycle.root.render(<Page />);
}

function windowPageOf(search: string): WindowPage | undefined {
  const name = new URLSearchParams(search).get('window');
  return name !== null && Object.hasOwn(WINDOW_PAGES, name)
    ? WINDOW_PAGES[name]
    : undefined;
}

async function startWindowPage(
  container: HTMLElement,
  page: WindowPage,
  stopLive: () => void,
): Promise<void> {
  const pageSession = new ControlSession(window.llp);
  const stopLogging = logUncaughtErrors(window.llp, `${page.title} window`);
  document.title = page.title;
  const pageRoot = createRoot(container);
  const lifecycle = {stopped: false};
  window.addEventListener(
    'pagehide',
    () => {
      lifecycle.stopped = true;
      pageRoot.unmount();
      stopLive();
      pageSession.dispose();
      stopLogging();
    },
    {once: true},
  );
  const Page = await page.load();
  if (lifecycle.stopped) return;
  pageRoot.render(
    <StrictMode>
      <Page session={pageSession} closeFlush={pageSession.closeFlush} />
    </StrictMode>,
  );
}

async function start(container: HTMLElement): Promise<void> {
  const view = new URLSearchParams(window.location.search).get('window');
  if (view === 'plugin') {
    return startStandaloneWindow(container, {
      title: '플러그인',
      load: async () =>
        (await import('@renderer/features/plugins/PluginWindow')).PluginWindow,
    });
  }
  const page = windowPageOf(window.location.search);
  const stopLogging =
    page === undefined
      ? logUncaughtErrors(window.llp, 'control window')
      : () => undefined;
  const stopLive = startLiveSync();
  const stopThemes = startThemesSync(window.llp);
  const stopMedia = startMediaSync(window.llp);
  if (page !== undefined) {
    await startWindowPage(container, page, () => {
      stopLive();
      stopThemes();
      stopMedia();
    });
    return;
  }
  const stopRemote =
    window.llp === undefined
      ? () => undefined
      : startRemoteControl(window.llp.remote);
  const stopService = startServiceSync();
  const stopOpenService = startOpenServiceSync();
  const session = new ControlSession(window.llp);
  const stopSong = startSongDraftSync(window.llp, session.report);
  const stopLabels = session.labels?.onRenamed(renameDraftLabel);
  const lifecycle: {stopped: boolean; root?: Root} = {stopped: false};
  window.addEventListener(
    'pagehide',
    () => {
      lifecycle.stopped = true;
      lifecycle.root?.unmount();
      stopLive();
      stopThemes();
      stopMedia();
      stopRemote();
      stopService();
      stopOpenService();
      stopSong();
      stopLabels?.();
      session.dispose();
      stopLogging();
    },
    {once: true},
  );
  const uiState = await loadUiState(window.llp);
  if (lifecycle.stopped) return;
  seedThumbnailScale(uiState);
  seedPreview(uiState);
  seedShowToolTab(uiState);
  detailsScale.seed(uiState);
  seedSlideSurfaceView(uiState);
  seedCanvasGrid(uiState);
  seedSlideColumns(uiState);
  const columnWidthStore = createColumnWidthStore(window.llp, uiState);
  lifecycle.root = createRoot(container);
  lifecycle.root.render(
    <StrictMode>
      <App
        columnWidthStore={columnWidthStore}
        session={session}
        uiState={uiState}
      />
    </StrictMode>,
  );
}

if (root !== null) {
  window.addEventListener('pagehide', installWindowTabCycle(window), {
    once: true,
  });
  start(root).catch((error: unknown) => console.error(error));
}
