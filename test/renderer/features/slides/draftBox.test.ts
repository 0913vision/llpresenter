import {describe, expect, it} from 'vitest';
import {draftBox} from '@renderer/features/slides/draftBox';

describe('draftBox', () => {
  const theme = {
    boxes: [
      {name: 'Lyrics', rows: 'many' as const},
      {name: 'Automatic', rows: 'one' as const, default: '{title}'},
    ],
  };

  it('allows a slide-owned text box', () => {
    expect(draftBox({content: ['{Lyrics}']}, theme)).toBe('Lyrics');
  });

  it('rejects automatic and mixed text', () => {
    expect(draftBox({content: ['{Automatic}']}, theme)).toBeUndefined();
    expect(draftBox({content: ['{Lyrics} {title}']}, theme)).toBeUndefined();
    expect(draftBox({content: ['fixed text']}, theme)).toBeUndefined();
  });
});
