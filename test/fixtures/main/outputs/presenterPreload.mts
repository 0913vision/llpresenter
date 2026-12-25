import {contextBridge, ipcRenderer} from 'electron';
import {emptyLiveState} from '@core/schema/live/live';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {shownText} from '@fixtures/core/liveSlide';
import {MAIN_SCREEN} from '@fixtures/core/screenIds';
import {screensDocument} from '@fixtures/core/screenDocuments';
import {themeOutput} from '@fixtures/core/themeOutput';

const state = emptyLiveState();
const api = mockLlpApi();
contextBridge.exposeInMainWorld(
  'llp',
  mockLlpApi({
    live: {
      get: () =>
        Promise.resolve({
          ...state,
          version: 1,
          outputs: {[MAIN_SCREEN]: true},
          item: {id: 'song', kind: 'song', source: 'external'},
          themeOutput: themeOutput(),
          layers: {
            ...state.layers,
            slide: {itemId: 'song', position: 0, ...shownText('Still slide')},
          },
        }),
    },
    settings: {
      get: request =>
        request.name === 'screens'
          ? Promise.resolve(screensDocument())
          : api.settings.get(request),
    },
    output: {
      reportReady: async report =>
        (await ipcRenderer.invoke('fixture-ready', report)) === true,
    },
  }),
);
