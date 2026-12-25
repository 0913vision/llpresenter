export type FitSignDraft = 'a' | 'b' | 'c';

export function parseFitSignDraft(value: string | null): FitSignDraft | null {
  return value === 'a' || value === 'b' || value === 'c' ? value : null;
}

export function isShrunk(
  size: number | undefined,
  original: number,
): size is number {
  return size !== undefined && size < original;
}

export function showsFitSign(
  draft: FitSignDraft | null,
  selected: boolean,
): boolean {
  return draft !== null && (draft === 'c' || selected);
}
