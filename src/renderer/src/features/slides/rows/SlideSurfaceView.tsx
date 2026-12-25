import {create} from 'zustand';
import type {JSX} from 'react';
import type {UiState} from '@core/schema/app/uiState';
import type {UiApi} from '@contracts/ipc/ui';
import {editorScale} from '@renderer/platform/thumbnailScale';
import {GRID_GAP, type SlideSurfaceMode} from './useSlideRowWindow';
import {ViewModeSwitch} from '@renderer/ui/choices/ViewModeSwitch';
import {ThumbnailSizeControl} from '@renderer/ui/choices/ThumbnailSizeControl';
import styles from './SlideSurfaceView.module.css';

const useView = create<{readonly mode: SlideSurfaceMode}>(() => ({
  mode: 'list',
}));

/** Takes the view that was saved on this computer. */
export function seedSlideSurfaceView(uiState: UiState): void {
  useView.setState({mode: uiState.layout?.normal?.editorSlideView ?? 'list'});
  editorScale.seed(uiState);
}

/** The current window's slide surface preference. */
export function useSlideSurfaceMode(): SlideSurfaceMode {
  return useView(view => view.mode);
}

function saveMode(
  mode: SlideSurfaceMode,
  ui: Pick<UiApi, 'setLayout'> | undefined,
): void {
  if (useView.getState().mode === mode) return;
  useView.setState({mode});
  ui?.setLayout({sizeClass: 'normal', editorSlideView: mode});
}

/** Switches between list and grid and sets the thumbnail size. */
export function SlideSurfaceView({
  ui,
  gridWidth,
  lockMode,
  onReturn,
}: {
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
  readonly gridWidth: number;
  readonly lockMode: boolean;
  readonly onReturn: () => void;
}): JSX.Element {
  const mode = useSlideSurfaceMode();
  const scale = editorScale.use();
  const changeView = (next: SlideSurfaceMode): void => {
    saveMode(next, ui);
    if (!lockMode) onReturn();
  };
  return (
    <div role="toolbar" aria-label="슬라이드 보기" className={styles.toolbar}>
      <ViewModeSwitch
        label="슬라이드 보기 방식"
        value={mode}
        disabled={lockMode}
        onChange={changeView}
      />
      <ThumbnailSizeControl
        compact
        value={scale}
        fit={{
          grid: {width: gridWidth, gap: GRID_GAP},
          disabled: lockMode && mode === 'list',
          onSelect: () => changeView('grid'),
        }}
        onChange={editorScale.show}
        onCommit={value => {
          editorScale.save(value, ui);
          const active = document.activeElement;
          if (
            !lockMode &&
            active instanceof HTMLInputElement &&
            active.type === 'range'
          ) {
            onReturn();
          }
        }}
      />
    </div>
  );
}
