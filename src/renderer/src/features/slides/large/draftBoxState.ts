import {create} from 'zustand';

type Alignment = 'left' | 'center' | 'right';
interface DraftBoxState {
  readonly id: string | null;
  readonly bold: boolean;
  readonly color: string;
  readonly size: number;
  readonly align: Alignment;
}
export const useDraftBox = create<DraftBoxState>(() => ({
  id: null,
  bold: false,
  color: '#FFFFFF',
  size: 100,
  align: 'center',
}));
export function selectDraftBox(id: string | null, size = 100): void {
  useDraftBox.setState({
    id,
    bold: false,
    color: '#FFFFFF',
    size,
    align: 'center',
  });
}
