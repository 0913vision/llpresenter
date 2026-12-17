import {create} from 'zustand';
import {TEXT_AREA_HEIGHT} from '@core/common/textAreaHeight';
import type {ShowTool} from '@renderer/features/tools/showTools';
import type {UiState} from '@core/schema/app/uiState';

interface ShowToolTab {
  readonly tool: ShowTool;
  readonly setTool: (tool: ShowTool) => void;
  readonly broadcastDescriptionHeight: number;
  readonly setBroadcastDescriptionHeight: (height: number) => void;
}

/** The chosen 진행 도구 tab, kept for the session across workspaces and size classes. */
export const useShowToolTab = create<ShowToolTab>((set, get) => ({
  tool: 'message',
  broadcastDescriptionHeight: TEXT_AREA_HEIGHT.min,
  setTool: tool => {
    set({tool});
    window.llp?.ui.setRememberedView({showToolTab: tool});
  },
  setBroadcastDescriptionHeight: broadcastDescriptionHeight => {
    if (get().broadcastDescriptionHeight === broadcastDescriptionHeight) return;
    set({broadcastDescriptionHeight});
    window.llp?.ui.setRememberedView({broadcastDescriptionHeight});
  },
}));
/** Opens the tab the UI state saved, or 메시지 when none was saved. */
export function seedShowToolTab(state: UiState): void {
  useShowToolTab.setState({
    tool: state.showToolTab ?? 'message',
    broadcastDescriptionHeight:
      state.broadcastDescriptionHeight ?? TEXT_AREA_HEIGHT.min,
  });
}
