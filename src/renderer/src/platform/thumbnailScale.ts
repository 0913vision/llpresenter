import {create} from 'zustand';
import type {ColumnLayout} from '@core/schema/app/appConfig';
import type {UiState} from '@core/schema/app/uiState';
import type {UiApi} from '@contracts/ipc/ui';
import {
  commitThumbnailScale,
  DEFAULT_THUMBNAIL_SCALE_PERCENT,
} from '@renderer/ui/choices/thumbnailSize';

type ScaleField = keyof Pick<
  ColumnLayout,
  | 'thumbnailScalePercent'
  | 'detailsSlideScalePercent'
  | 'editorSlideScalePercent'
>;

interface ThumbnailScaleView {
  readonly shown: number;
  readonly saved: number;
}

/** Each grid keeps its own renderer state and saved layout field. */
export function createThumbnailScaleStore(field: ScaleField) {
  const state = create<ThumbnailScaleView>(() => ({
    shown: DEFAULT_THUMBNAIL_SCALE_PERCENT,
    saved: DEFAULT_THUMBNAIL_SCALE_PERCENT,
  }));
  const use = (): number => state(view => view.shown);
  const show = (percent: number): void => {
    state.setState({shown: commitThumbnailScale(percent)});
  };
  const save = (
    percent: number,
    ui: Pick<UiApi, 'setLayout'> | undefined = window.llp?.ui,
  ): void => {
    const whole = commitThumbnailScale(percent);
    show(whole);
    if (whole === state.getState().saved) return;
    state.setState({saved: whole});
    ui?.setLayout({sizeClass: 'normal', [field]: whole});
  };
  const seed = ({layout}: UiState): void => {
    const percent = commitThumbnailScale(
      layout?.normal?.[field] ??
        layout?.narrow?.[field] ??
        layout?.wide?.[field] ??
        DEFAULT_THUMBNAIL_SCALE_PERCENT,
    );
    state.setState({shown: percent, saved: percent});
  };
  return {use, show, save, seed};
}

export const showGridScale = createThumbnailScaleStore('thumbnailScalePercent');

/** Starts the thumbnail size from what the last session remembered. */
export function seedThumbnailScale(uiState: UiState): void {
  showGridScale.seed(uiState);
}

/** The thumbnail size of the details panel's slides, kept apart from the Show grid's. */
export const detailsScale = createThumbnailScaleStore(
  'detailsSlideScalePercent',
);

export const editorScale = createThumbnailScaleStore('editorSlideScalePercent');
