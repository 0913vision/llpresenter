import {create} from 'zustand';
import type {JSX} from 'react';
import type {UiState} from '@core/schema/app/uiState';
import type {SizeClass} from '@core/schema/app/appConfig';
import type {UiApi} from '@contracts/ipc/ui';
import {editorScale} from '@renderer/platform/thumbnailScale';
import type {SlideSurfaceMode} from './useSlideRowWindow';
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
  sizeClass,
  lockMode,
}: {
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
  readonly sizeClass: SizeClass;
  readonly lockMode: boolean;
}): JSX.Element {
  const mode = useSlideSurfaceMode();
  const scale = editorScale.use(sizeClass);
  const columns = editorScale.useFit(sizeClass);
  const percent = editorScale.useFitPercent(sizeClass);
  return (
    <div role="toolbar" aria-label="슬라이드 보기" className={styles.toolbar}>
      <ViewModeSwitch
        label="슬라이드 보기 방식"
        value={mode}
        disabled={lockMode}
        onChange={next => saveMode(next, ui)}
      />
      <ThumbnailSizeControl
        compact
        value={scale}
        fit={{
          columns: mode === 'grid' ? columns : null,
          percent: mode === 'grid' ? percent : undefined,
          disabled: lockMode && mode === 'list',
          onSelect: next => {
            editorScale.saveFit(sizeClass, next, ui);
            saveMode('grid', ui);
          },
        }}
        onChange={value => editorScale.show(sizeClass, value)}
        onCommit={value => editorScale.save(sizeClass, value, ui)}
      />
    </div>
  );
}
