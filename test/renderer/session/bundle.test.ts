import {afterEach, expect, it, vi} from 'vitest';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {transferBundle} from '@renderer/session/bundle';
import type {Notice} from '@renderer/ui/popups/notices';

afterEach(() => {
  delete window.llp;
});

it.each([true, false])(
  'reports reused theme fonts only with a verified catalog (%s)',
  async verified => {
    window.llp = mockLlpApi({
      fonts: {snapshot: async () => ({verified, families: []})},
      service: {
        bundle: async () => ({
          kind: 'imported',
          service: null,
          songs: 1,
          media: 0,
          themes: 0,
          themeFonts: ['Morning', 'Pretendard', 'Evening'],
        }),
      },
    });
    const report = vi.fn<(notice: Notice) => void>();
    await transferBundle({kind: 'import'}, report);
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0]?.[0].detail).toBe(
      verified
        ? '이 컴퓨터에 Morning, Evening 글꼴이 없으므로 Pretendard로 표시합니다.'
        : undefined,
    );
  },
);
