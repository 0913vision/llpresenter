import {describe, expect, it} from 'vitest';
import {
  preview,
  type Row,
} from '@renderer/features/tools/youtube/HymnBroadcastDraft';

const sections = new Map<string, Row[]>([
  [
    '헌금',
    [
      {title: '기쁜 소리 들리니', hymn: {hymnal: 'new', number: 518}},
      {title: '다른 곡', hymn: undefined},
    ],
  ],
]);

describe('hymn broadcast draft values', () => {
  it('keeps names as shown and exposes separate hymn parts', () => {
    expect(preview('{헌금.곡.1}', sections)).toBe('기쁜 소리 들리니');
    expect(
      preview('{헌금.곡.1.찬송가} {헌금.곡.1.장}장 {헌금.곡.1}', sections),
    ).toBe('새찬송가 518장 기쁜 소리 들리니');
    expect(preview('{헌금.곡.*}', sections)).toBe('기쁜 소리 들리니\n다른 곡');
  });
  it('leaves unavailable hymn values and missing items visible', () => {
    expect(preview('{헌금.곡.2.장} {헌금.곡.3}', sections)).toBe(
      '{헌금.곡.2.장} {헌금.곡.3}',
    );
    expect(preview('{헌금.곡.1.제목} {헌금.곡.*.장}', sections)).toBe(
      '{헌금.곡.1.제목} {헌금.곡.*.장}',
    );
  });
});
