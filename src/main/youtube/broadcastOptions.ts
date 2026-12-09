import type {
  YoutubeCommand,
  YoutubePreferences,
} from '@core/schema/youtube/youtubeIpc';
import type {YoutubeClient} from './client';
import {YoutubeError} from './failure';

type Options = Extract<YoutubeCommand, {kind: 'saveBroadcastOptions'}>;
type Changes = Partial<YoutubePreferences>;

interface OptionResult {
  readonly applied: Changes;
  readonly failures: string[];
}

/** Applies each independently writable part and reports which defaults can be saved. */
export async function applyBroadcastOptions(
  client: YoutubeClient,
  id: string,
  {details, thumbnail}: Pick<Options, 'details' | 'thumbnail'>,
): Promise<OptionResult> {
  const {
    category,
    madeForKids,
    license,
    comments: _comments,
    unlistReplay: _unlistReplay,
    ...content
  } = details ?? {};
  const applied: Changes = {};
  const failures: string[] = [];

  async function apply(
    label: string,
    changes: Changes,
    update: () => Promise<void>,
  ): Promise<void> {
    try {
      await update();
      Object.assign(applied, changes);
    } catch (cause) {
      failures.push(
        `${label}: ${cause instanceof YoutubeError ? cause.message : 'YouTube 요청을 처리하지 못했습니다.'}`,
      );
    }
  }

  if (Object.keys(content).length > 0) {
    await apply('방송 옵션', content, () =>
      client.updateContentDetails(id, content),
    );
  }
  if (category !== undefined) {
    await apply('카테고리', {category}, () =>
      client.updateVideoCategory(id, category),
    );
  }
  if (madeForKids !== undefined) {
    await apply('아동용 영상', {madeForKids}, () =>
      client.updateMadeForKids(id, madeForKids),
    );
  }
  if (license !== undefined) {
    await apply('라이선스', {license}, () => client.updateLicense(id, license));
  }
  if (thumbnail === null) {
    failures.push('현재 방송의 미리보기 이미지는 삭제할 수 없습니다.');
  } else if (thumbnail !== undefined) {
    await apply('미리보기 이미지', {thumbnail}, () =>
      client.setThumbnail(id, thumbnail),
    );
  }
  return {applied, failures};
}
