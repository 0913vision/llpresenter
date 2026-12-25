import {describe, expect, it} from 'vitest';
import {
  isShrunk,
  parseFitSignDraft,
  showsFitSign,
} from '@renderer/features/slides/large/fitDraft';

describe('fit sign drafts', () => {
  it('accepts only the three draft switches', () => {
    expect(['a', 'b', 'c'].map(parseFitSignDraft)).toEqual(['a', 'b', 'c']);
    expect(parseFitSignDraft(null)).toBeNull();
    expect(parseFitSignDraft('other')).toBeNull();
  });
  it('marks only sizes smaller than the configured size', () => {
    expect(isShrunk(69, 104)).toBe(true);
    expect(isShrunk(104, 104)).toBe(false);
    expect(isShrunk(undefined, 104)).toBe(false);
  });
  it('shows selected boxes in every draft and unselected boxes only in c', () => {
    expect(showsFitSign('a', true)).toBe(true);
    expect(showsFitSign('b', false)).toBe(false);
    expect(showsFitSign('c', false)).toBe(true);
    expect(showsFitSign(null, true)).toBe(false);
  });
});
