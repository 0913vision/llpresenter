import {create} from 'zustand';
import {BROADCAST_DESCRIPTION_DEFAULT_HEIGHT} from '@core/schema/app/appConfig';
import type {ShowTool} from '@renderer/features/tools/showTools';
import type {UiState} from '@core/schema/app/uiState';

interface ShowToolTab {
  readonly tool: ShowTool;
  readonly setTool: (tool: ShowTool) => void;
  readonly broadcastDescriptionHeight: number;
  readonly setBroadcastDescriptionHeight: (height: number) => void;
  readonly kakaoMessageHeight: number | undefined;
  readonly setKakaoMessageHeight: (height: number) => void;
}

/** The chosen 진행 도구 tab, kept for the session across workspaces and size classes. */
export const useShowToolTab = create<ShowToolTab>((set, get) => ({
  tool: 'message',
  broadcastDescriptionHeight: BROADCAST_DESCRIPTION_DEFAULT_HEIGHT,
  kakaoMessageHeight: undefined,
  setTool: tool => {
    set({tool});
    window.llp?.ui.setRememberedView({showToolTab: tool});
  },
  setBroadcastDescriptionHeight: broadcastDescriptionHeight => {
    if (get().broadcastDescriptionHeight === broadcastDescriptionHeight) return;
    set({broadcastDescriptionHeight});
    window.llp?.ui.setRememberedView({broadcastDescriptionHeight});
  },
  setKakaoMessageHeight: kakaoMessageHeight => {
    if (get().kakaoMessageHeight === kakaoMessageHeight) return;
    set({kakaoMessageHeight});
    window.llp?.ui.setRememberedView({kakaoMessageHeight});
  },
}));
/** Opens the tab the UI state saved, or 메시지 when none was saved. */
export function seedShowToolTab(state: UiState): void {
  useShowToolTab.setState({
    tool: state.showToolTab ?? 'message',
    broadcastDescriptionHeight:
      state.broadcastDescriptionHeight ?? BROADCAST_DESCRIPTION_DEFAULT_HEIGHT,
    kakaoMessageHeight: state.kakaoMessageHeight,
  });
}
