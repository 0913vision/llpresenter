import {expect, it} from 'vitest';
import {notesLandingOffset} from '@renderer/app/slideNotes/notesDockGeometry';

it('keeps the slot above the tools when the tools have room for it', () => {
  expect(
    notesLandingOffset({
      insertionHeight: 116,
      unusedToolsHeight: 160,
      shrinkablePreviewHeight: 160,
    }),
  ).toBe(0);
});

it('accounts for preview shrinkage without moving past its minimum height', () => {
  const insertionHeight = 116;
  const unusedToolsHeight = 24;
  expect(
    notesLandingOffset({
      insertionHeight,
      unusedToolsHeight,
      shrinkablePreviewHeight: 160,
    }),
  ).toBe(92);
  expect(
    notesLandingOffset({
      insertionHeight,
      unusedToolsHeight,
      shrinkablePreviewHeight: 50,
    }),
  ).toBe(50);
});
