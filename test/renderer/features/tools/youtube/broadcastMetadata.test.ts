import {expect, it} from 'vitest';
import {broadcastMetadataReason} from '@renderer/features/tools/youtube/broadcastMetadata';

it.each([
  [' ', '', '방송 제목을 입력하십시오.'],
  ['a'.repeat(101), '', '방송 제목은 100자 이하로 입력하십시오.'],
  ['a', 'b'.repeat(5_001), '방송 설명은 5,000자 이하로 입력하십시오.'],
  ['a'.repeat(100), 'b'.repeat(5_000), undefined],
])(
  'explains the field that blocks creating a broadcast (%#)',
  (title, description, reason) => {
    expect(broadcastMetadataReason(title, description)).toBe(reason);
  },
);
