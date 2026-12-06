import {create} from 'zustand';
import {sizeClasses, type SizeClass} from '@core/schema/app/appConfig';
import type {UiState} from '@core/schema/app/uiState';
import type {UiApi} from '@contracts/ipc/ui';
import {
  clampThumbnailScale,
  commitThumbnailScale,
  DEFAULT_THUMBNAIL_SCALE_PERCENT,
} from '@renderer/ui/choices/thumbnailSize';

type ScaleBySizeClass = Readonly<Partial<Record<SizeClass, number>>>;
type ScaleField = 'thumbnailScalePercent' | 'detailsSlideScalePercent';
interface ThumbnailScaleView {
  readonly shown: ScaleBySizeClass;
  readonly saved: ScaleBySizeClass;
}

/** Each grid keeps its own renderer state and saved layout field. */
export function createThumbnailScaleStore(field: ScaleField) {
  const state = create<ThumbnailScaleView>(() => ({shown: {}, saved: {}}));
  const use = (sizeClass: SizeClass): number =>
    state(view => view.shown[sizeClass] ?? DEFAULT_THUMBNAIL_SCALE_PERCENT);
  const show = (sizeClass: SizeClass, percent: number): void => {
    state.setState(view => ({
      shown: {...view.shown, [sizeClass]: clampThumbnailScale(percent)},
    }));
  };
  const save = (
    sizeClass: SizeClass,
    percent: number,
    ui: Pick<UiApi, 'setLayout'> | undefined = window.llp?.ui,
  ): void => {
    const whole = commitThumbnailScale(percent);
    show(sizeClass, whole);
    if (
      whole ===
      (state.getState().saved[sizeClass] ?? DEFAULT_THUMBNAIL_SCALE_PERCENT)
    ) {
      return;
    }
    state.setState(view => ({saved: {...view.saved, [sizeClass]: whole}}));
    ui?.setLayout({sizeClass, [field]: whole});
  };
  const seed = (uiState: UiState): void => {
    const saved: Partial<Record<SizeClass, number>> = {};
    for (const sizeClass of sizeClasses) {
      const percent = uiState.layout?.[sizeClass]?.[field];
      if (percent !== undefined) {
        saved[sizeClass] = commitThumbnailScale(percent);
      }
    }
    state.setState({shown: saved, saved});
  };
  return {use, show, save, seed};
}

const showGridScale = createThumbnailScaleStore('thumbnailScalePercent');
/** The 진행 slide grid's thumbnail size, in percent. */
export function useThumbnailScale(): number {
  return showGridScale.use('normal');
}
/** Shows a thumbnail size while the operator drags, without saving it. */
export function showThumbnailScale(percent: number): void {
  showGridScale.show('normal', percent);
}
/** Saves the thumbnail size the operator settled on. */
export function saveThumbnailScale(percent: number): void {
  showGridScale.save('normal', percent);
}
/** Starts the thumbnail size from what the last session remembered. */
export function seedThumbnailScale({layout}: UiState): void {
  const percent =
    layout?.normal?.thumbnailScalePercent ??
    layout?.narrow?.thumbnailScalePercent ??
    layout?.wide?.thumbnailScalePercent;
  showGridScale.seed(
    percent === undefined
      ? {}
      : {layout: {normal: {thumbnailScalePercent: percent}}},
  );
}

/** The thumbnail size of the 세부정보 panel's slides, kept apart from the 진행 grid's. */
export const detailsScale = createThumbnailScaleStore(
  'detailsSlideScalePercent',
);
