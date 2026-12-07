import {create} from 'zustand';
import {sizeClasses, type SizeClass} from '@core/schema/app/appConfig';
import type {ThumbnailFitColumns} from '@core/schema/app/thumbnailFit';
import type {UiState} from '@core/schema/app/uiState';
import type {UiApi} from '@contracts/ipc/ui';
import {
  commitThumbnailScale,
  DEFAULT_THUMBNAIL_SCALE_PERCENT,
} from '@renderer/ui/choices/thumbnailSize';

type BySizeClass<T> = Readonly<Partial<Record<SizeClass, T>>>;
const fitFields = {
  thumbnailScalePercent: 'thumbnailFitColumns',
  detailsSlideScalePercent: 'detailsSlideFitColumns',
  editorSlideScalePercent: 'editorSlideFitColumns',
} as const;
type ScaleField = keyof typeof fitFields;
type FitBySizeClass = BySizeClass<ThumbnailFitColumns | null>;

function fitForClass(
  fit: FitBySizeClass,
  sizeClass: SizeClass,
): ThumbnailFitColumns | null {
  const own = fit[sizeClass];
  if (own !== undefined) return own;
  return fit.normal ?? fit.narrow ?? fit.wide ?? null;
}
interface ThumbnailScaleView {
  readonly shown: BySizeClass<number>;
  readonly saved: BySizeClass<number>;
  readonly fit: FitBySizeClass;
  readonly shownFit: FitBySizeClass;
  readonly measured: BySizeClass<number>;
}

/** Each grid keeps its own renderer state and saved layout field. */
export function createThumbnailScaleStore(
  field: ScaleField,
  fixedSizeClass?: SizeClass,
) {
  const fitField = fitFields[field];
  const state = create<ThumbnailScaleView>(() => ({
    shown: {},
    saved: {},
    fit: {},
    shownFit: {},
    measured: {},
  }));
  const use = (sizeClass: SizeClass): number =>
    state(
      view =>
        view.shown[fixedSizeClass ?? sizeClass] ??
        DEFAULT_THUMBNAIL_SCALE_PERCENT,
    );
  const useFit = (sizeClass: SizeClass): ThumbnailFitColumns | null =>
    state(view => fitForClass(view.shownFit, sizeClass));
  const useFitPercent = (sizeClass: SizeClass): number | undefined =>
    state(view =>
      fitForClass(view.shownFit, sizeClass) === null
        ? undefined
        : view.measured[sizeClass],
    );
  const measure = (sizeClass: SizeClass, percent: number): void => {
    if (state.getState().measured[sizeClass] === percent) return;
    state.setState(view => ({
      measured: {...view.measured, [sizeClass]: percent},
    }));
  };
  const show = (sizeClass: SizeClass, percent: number): void => {
    state.setState(view => ({
      shown: {
        ...view.shown,
        [fixedSizeClass ?? sizeClass]: commitThumbnailScale(percent),
      },
      shownFit:
        fitForClass(view.shownFit, sizeClass) === null
          ? view.shownFit
          : {...view.shownFit, [sizeClass]: null},
    }));
  };
  const save = (
    sizeClass: SizeClass,
    percent: number,
    ui: Pick<UiApi, 'setLayout'> | undefined = window.llp?.ui,
  ): void => {
    const whole = commitThumbnailScale(percent);
    const key = fixedSizeClass ?? sizeClass;
    const {saved, fit} = state.getState();
    const changed = whole !== (saved[key] ?? DEFAULT_THUMBNAIL_SCALE_PERCENT);
    const wasFitted = fitForClass(fit, sizeClass) !== null;
    show(sizeClass, whole);
    if (!changed && !wasFitted) return;
    state.setState({
      saved: {...saved, [key]: whole},
      fit: wasFitted ? {...fit, [sizeClass]: null} : fit,
    });
    if (wasFitted && key !== sizeClass) {
      ui?.setLayout({sizeClass, [fitField]: null});
    }
    ui?.setLayout({
      sizeClass: key,
      [field]: whole,
      ...(wasFitted && key === sizeClass ? {[fitField]: null} : {}),
    });
  };
  const saveFit = (
    sizeClass: SizeClass,
    columns: ThumbnailFitColumns,
    ui: Pick<UiApi, 'setLayout'> | undefined = window.llp?.ui,
  ): void => {
    const {fit} = state.getState();
    state.setState(view => ({
      fit: {...fit, [sizeClass]: columns},
      shownFit: {...view.shownFit, [sizeClass]: columns},
    }));
    if (fit[sizeClass] !== columns) {
      ui?.setLayout({sizeClass, [fitField]: columns});
    }
  };
  const seed = ({layout}: UiState): void => {
    const saved: Partial<Record<SizeClass, number>> = {};
    const fit: Partial<Record<SizeClass, ThumbnailFitColumns | null>> = {};
    for (const sizeClass of sizeClasses) {
      const percent = layout?.[sizeClass]?.[field];
      const columns = layout?.[sizeClass]?.[fitField];
      if (percent !== undefined) {
        saved[sizeClass] = commitThumbnailScale(percent);
      }
      if (columns !== undefined) fit[sizeClass] = columns;
    }
    if (fixedSizeClass !== undefined && field === 'thumbnailScalePercent') {
      const percent = saved[fixedSizeClass] ?? saved.narrow ?? saved.wide;
      if (percent !== undefined) saved[fixedSizeClass] = percent;
    }
    state.setState({shown: saved, saved, fit, shownFit: fit, measured: {}});
  };
  return {use, show, save, seed, useFit, useFitPercent, saveFit, measure};
}

export const showGridScale = createThumbnailScaleStore(
  'thumbnailScalePercent',
  'normal',
);

/** Starts the thumbnail size from what the last session remembered. */
export function seedThumbnailScale(uiState: UiState): void {
  showGridScale.seed(uiState);
}

/** The thumbnail size of the details panel's slides, kept apart from the Show grid's. */
export const detailsScale = createThumbnailScaleStore(
  'detailsSlideScalePercent',
);

export const editorScale = createThumbnailScaleStore(
  'editorSlideScalePercent',
  'normal',
);
