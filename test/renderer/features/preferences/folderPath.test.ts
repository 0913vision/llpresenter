import {expect, it} from 'vitest';
import {fitFolderPath} from '@renderer/features/preferences/folderPath';

const path = 'C:\\data\\공유 폴더\\Songs';

it('keeps the full path when it fits and preserves the end when space runs out', () => {
  const width = (text: string) => text.length;
  expect(fitFolderPath(path, path.length, width)).toBe(path);
  expect(fitFolderPath(path, 12, width)).toBe('C:\\da…\\Songs');
  expect(fitFolderPath(path, 1, width)).toBe('…');
});

it('fits the measured text without splitting a character', () => {
  const width = (text: string) => text.replaceAll('곡', 'xx').length;
  expect(fitFolderPath('C:\\곡\\📁', 6, width)).toBe('C:…\\📁');
});
