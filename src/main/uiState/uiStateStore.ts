import type {AppLayout} from '@core/schema/app/appConfig';
import type {
  LayoutChange,
  RememberedViewChange,
  UiState,
} from '@core/schema/app/uiState';
import type {UiStateFields} from '../store/locations/appConfigFile';
import {withLayoutChange} from './layout';

/**
 * The UI state of the control window, kept in the UI fields of `app.json`.
 * The data store owns the file: this class never reads, parses, or writes it,
 * it only reads the fields and hands over the changed ones.
 */
export class UiStateStore {
  constructor(private readonly fields: UiStateFields) {}

  /** The UI state for the control window. */
  get state(): UiState {
    const {
      layout,
      notesPaneCollapsed,
      mediaStrip,
      mediaBrowser,
      previewBig,
      previewBigVisible,
      macroView,
      macroCollection,
      showToolTab,
      broadcastDescriptionHeight,
      kakaoMessageHeight,
      slideColumns,
      canvasGrid,
    } = this.fields.read();
    return {
      ...(layout === undefined ? {} : {layout}),
      ...(notesPaneCollapsed === undefined ? {} : {notesPaneCollapsed}),
      ...(mediaStrip === undefined ? {} : {mediaStrip}),
      ...(mediaBrowser === undefined ? {} : {mediaBrowser}),
      ...(previewBig === undefined ? {} : {previewBig}),
      ...(previewBigVisible === undefined ? {} : {previewBigVisible}),
      ...(macroView === undefined ? {} : {macroView}),
      ...(macroCollection === undefined ? {} : {macroCollection}),
      ...(showToolTab === undefined ? {} : {showToolTab}),
      ...(broadcastDescriptionHeight === undefined
        ? {}
        : {broadcastDescriptionHeight}),
      ...(kakaoMessageHeight === undefined ? {} : {kakaoMessageHeight}),
      ...(slideColumns === undefined ? {} : {slideColumns}),
      ...(canvasGrid === undefined ? {} : {canvasGrid}),
    };
  }

  /** Changes only the views that are given; null forgets the 모음. */
  setRememberedView({
    macroCollection,
    mediaBrowser,
    ...rest
  }: RememberedViewChange): void {
    this.fields.change({
      ...rest,
      ...(macroCollection === undefined
        ? {}
        : {macroCollection: macroCollection ?? undefined}),
      ...(mediaBrowser === undefined
        ? {}
        : {
            mediaBrowser: {...this.fields.read().mediaBrowser, ...mediaBrowser},
          }),
    });
  }

  /** Merges a layout change into its size class, field by field. */
  setLayout(change: LayoutChange): void {
    const layout: AppLayout = withLayoutChange(
      this.fields.read().layout,
      change,
    );
    this.fields.change({layout});
  }
}
