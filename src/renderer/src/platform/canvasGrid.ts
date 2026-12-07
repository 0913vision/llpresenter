import {create} from 'zustand';
import {CANVAS_GRID, type CanvasGrid} from '@core/schema/app/canvasGrid';
import type {UiState} from '@core/schema/app/uiState';

/** The shared grid preferences of the control window. */
export const useCanvasGrid = create<CanvasGrid>(() => CANVAS_GRID);

export function seedCanvasGrid({canvasGrid = CANVAS_GRID}: UiState): void {
  useCanvasGrid.setState(canvasGrid);
}

export function changeCanvasGrid(change: Partial<CanvasGrid>): void {
  useCanvasGrid.setState(change);
  window.llp?.ui.setRememberedView({canvasGrid: useCanvasGrid.getState()});
}
