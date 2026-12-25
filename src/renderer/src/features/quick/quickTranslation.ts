import {create} from 'zustand';
import type {TranslationId} from '@core/schema/common/ids';

/** The quick field and toolbar share the operator's current edition. */
export const useQuickTranslation = create<{
  selected: TranslationId | undefined;
}>(() => ({selected: undefined}));
