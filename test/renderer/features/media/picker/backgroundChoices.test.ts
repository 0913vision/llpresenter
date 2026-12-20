import {fixtureMedia, itemMedia} from '@fixtures/core/mediaList';
import {describe, expect, it} from 'vitest';
import {APP_PICTURE_IDS} from '@core/theme/pictures';
import {
  backgroundName,
  backgroundMedia,
  missingBackgroundTip,
} from '@renderer/features/media/picker/backgroundChoices';
import {mediaName} from '@renderer/features/media/mediaEntries';

const {items} = itemMedia().value;

describe('background names', () => {
  it('distinguishes no song default from a missing picture or an audio reference', () => {
    expect(backgroundName(items, undefined)).toBe('없음');
    expect(backgroundName(items, fixtureMedia.warm)).toBe('따뜻한 빛');
    expect(backgroundName([], fixtureMedia.warm)).toBe('배경 파일 없음');
    expect(backgroundName(items, fixtureMedia.hymn)).toBe('배경 파일 없음');
    expect(backgroundName([], APP_PICTURE_IDS.notice)).toBe('광고 배경');
  });
  it('names known missing files and does not invent a name for an absent catalog entry', () => {
    expect(missingBackgroundTip('Warm light')).toContain('Warm light');
    expect(missingBackgroundTip()).toContain('이름을 알 수 없는 배경');
  });
  it('names media without a name', () => {
    const [first] = items;
    if (first === undefined) throw new Error('No media');
    expect(mediaName({...first, name: ''})).toBe('이름 없는 미디어');
  });
});

it('names an existing internal slide picture while keeping it out of the picker', () => {
  const first = items.find(item => item.kind === 'image');
  if (first === undefined) throw new Error('Missing fixture image');
  const picture = {...first, internal: true as const, name: ''};
  expect(backgroundName([picture], picture.id)).toBe('슬라이드 그림');
  expect(backgroundMedia([picture])).toEqual([]);
});
