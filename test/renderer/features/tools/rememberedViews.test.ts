import {afterEach, expect, it, vi} from 'vitest';
import {createScreenId} from '@core/schema/common/ids';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {
  seedPreview,
  showLarge,
  usePreview,
} from '@renderer/session/show/preview';
import {
  seedShowToolTab,
  useShowToolTab,
} from '@renderer/features/tools/showToolTab';

afterEach(() => {
  delete window.llp;
});

it('restores and saves the large preview and last tool', () => {
  const screen = createScreenId('00000000-0000-4000-8000-000000000001');
  const save = vi.fn();
  window.llp = mockLlpApi({ui: {setRememberedView: save}});
  seedPreview({previewBig: screen});
  seedShowToolTab({showToolTab: 'timer'});
  expect(usePreview.getState().largeScreenId).toBe(screen);
  expect(useShowToolTab.getState().tool).toBe('timer');
  showLarge(screen);
  useShowToolTab.getState().setTool('macro');
  expect(save).toHaveBeenCalledWith({previewBig: screen});
  expect(save).toHaveBeenCalledWith({showToolTab: 'macro'});
});

it('restores the broadcast description height and saves a changed height', () => {
  const save = vi.fn();
  window.llp = mockLlpApi({ui: {setRememberedView: save}});
  seedShowToolTab({});
  expect(useShowToolTab.getState().broadcastDescriptionHeight).toBe(176);
  seedShowToolTab({broadcastDescriptionHeight: 190});
  const state = useShowToolTab.getState();
  expect(state.broadcastDescriptionHeight).toBe(190);
  state.setBroadcastDescriptionHeight(190);
  expect(save).not.toHaveBeenCalled();
  state.setBroadcastDescriptionHeight(72);
  expect(save).toHaveBeenCalledWith({broadcastDescriptionHeight: 72});
});

it('restores and saves the Kakao message height independently', () => {
  const save = vi.fn();
  window.llp = mockLlpApi({ui: {setRememberedView: save}});
  seedShowToolTab({});
  expect(useShowToolTab.getState().kakaoMessageHeight).toBeUndefined();
  seedShowToolTab({broadcastDescriptionHeight: 190, kakaoMessageHeight: 220});
  const state = useShowToolTab.getState();
  expect(state.kakaoMessageHeight).toBe(220);
  state.setKakaoMessageHeight(220);
  expect(save).not.toHaveBeenCalled();
  state.setKakaoMessageHeight(72);
  expect(save).toHaveBeenCalledWith({kakaoMessageHeight: 72});
  expect(useShowToolTab.getState().broadcastDescriptionHeight).toBe(190);
});
