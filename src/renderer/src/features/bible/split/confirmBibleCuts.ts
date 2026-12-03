import {InTurnByKey} from '@core/common/inTurn';
import type {LlpApi} from '@contracts/ipc/api';
import {type VerseInput, entryFor, saveCuts} from '@core/bible';
import type {
  BibleCutEntry,
  BibleCutSelection,
} from '@core/schema/bible/bibleCuts';

/** Confirmations of one settings channel, one after another. */
const confirmations = new InTurnByKey<LlpApi['settings']>();

/** Serializes confirmations and merges against the current settings revision. */
export function confirmBibleCuts(
  api: LlpApi['settings'],
  verse: VerseInput,
  cuts: readonly number[] | BibleCutSelection,
): Promise<BibleCutEntry> {
  return confirmations.run(api, () => saveConfirmedCuts(api, verse, cuts));
}

async function saveConfirmedCuts(
  api: LlpApi['settings'],
  verse: VerseInput,
  cuts: readonly number[] | BibleCutSelection,
): Promise<BibleCutEntry> {
  const entry = entryFor(verse.text, cuts, new Date().toISOString());
  for (let attempt = 0; attempt < 3; attempt++) {
    const document = await api.get({name: 'bibleCuts'});
    if (document.name !== 'bibleCuts' || document.access !== 'editable') {
      throw new Error('절 나누기를 저장하지 못했습니다.');
    }
    const value = saveCuts(document.value, verse.reference, entry);
    if (value === null) {
      throw new Error(
        '절 나누기를 저장하지 못했습니다. 구절 수가 제한을 넘었습니다.',
      );
    }
    const result = await api.edit({
      type: 'settings.update',
      name: 'bibleCuts',
      baseRevision: document.revision,
      value,
    });
    if (result.ok) return entry;
    if (result.error.reason !== 'stale') {
      throw new Error('절 나누기를 저장하지 못했습니다.');
    }
  }
  throw new Error(
    '절 나누기를 저장하지 못했습니다. 다른 창에서 절 나누기를 변경했습니다.',
  );
}
