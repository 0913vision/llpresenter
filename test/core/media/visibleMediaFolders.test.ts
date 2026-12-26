import {describe, expect, it} from 'vitest';
import {visibleMediaFolders} from '@core/media/visibleMediaFolders';

describe('media folder visibility', () => {
  const folders = ['empty', 'imported', 'imported/slides'];
  const picture = {file: 'imported/slides/slide.png', internal: true as const};

  it('hides an internal-only branch and keeps empty folders', () => {
    expect(visibleMediaFolders(folders, [picture])).toEqual(['empty']);
  });

  it('shows the mixed folder and its ancestors when a user adds media', () => {
    const items = [picture, {file: 'imported/slides/background.jpg'}];
    expect(visibleMediaFolders(folders, items)).toEqual(folders);
  });

  it('hides only the internal child when the parent has visible media', () => {
    const items = [picture, {file: 'imported/background.jpg'}];
    expect(visibleMediaFolders(folders, items)).toEqual(['empty', 'imported']);
  });

  it('keeps empty folders when only a legacy root picture exists', () => {
    expect(
      visibleMediaFolders(folders, [{...picture, file: 'slide.png'}]),
    ).toEqual(folders);
  });
});
