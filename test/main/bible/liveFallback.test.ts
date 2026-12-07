import {afterEach, expect, it, vi} from 'vitest';
import {join} from 'node:path';
import {BIBLE_BOOKS} from '@core/bible/bibleBooks';
import {parseBibleLookupRequest} from '@core/schema/bible/bibleLookup';
import {defaultPreferences} from '@core/schema/app/preferences';
import {parseSettingsDocument} from '@core/schema/app/settingsDocuments';
import {BibleLookupSession} from '@main/bible/lookup';
import {bibleFolder} from '@fixtures/main/bible/mockBibleFolder';
import {translationFile} from '@fixtures/core/bible/testFiles';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';

vi.mock('@main/bible/chapterFile', async () => ({
  ...(await import('@fixtures/main/bible/mockBibleFolder')),
}));
vi.mock('@main/bible/liveChapterDisk', async () => ({
  ...(await import('@fixtures/main/bible/mockBibleFolder')),
}));

const log = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  flush: async () => undefined,
};
const response =
  '<div id="tdBible1"><span><b class="number">1</b>placeholder</span></div>';
afterEach(() => vi.unstubAllGlobals());
function setup(partial: boolean, complete = false, id = 'sample') {
  const folder = bibleFolder.create();
  if (partial) {
    bibleFolder.put(
      join(folder, 'sample.llbible'),
      translationFile(complete ? BIBLE_BOOKS.map(book => book.id) : [43]),
    );
  }
  const document = parseSettingsDocument({
    name: 'bible',
    value: {
      format: 'llsettings.bible',
      schemaVersion: 1,
      translations: [
        {
          id,
          name: 'Sample',
          lang: 'ko',
          file: 'sample.llbible',
          default: true,
        },
      ],
      recents: [],
    },
    access: 'editable',
    revision: 1,
  });
  if (!document.ok || document.value.name !== 'bible') {
    throw Error('Invalid settings');
  }
  const value = document.value;
  return new BibleLookupSession({
    folder,
    settings: Promise.resolve({
      get: () => value,
      preferences: () => defaultPreferences,
      subscribe: () => () => undefined,
    }),
    log,
  });
}
function request(input: string, translation = 'sample') {
  const parsed = parseBibleLookupRequest({input, translation});
  if (!parsed.ok) throw Error('Invalid request');
  return parsed.value;
}
it('resolves spaced references, psalm chapters and English abbreviations through the live source', async () => {
  const html = `<div id="tdBible1">${Array.from({length: 36}, (_, index) => `<span><b class="number">${index + 1}</b>placeholder</span>`).join('')}</div>`;
  const fetch = vi.fn().mockResolvedValue({ok: true, text: async () => html});
  vi.stubGlobal('fetch', fetch);
  const session = setup(false, false, 'gae');
  try {
    for (const [input, ref] of [
      ['요 3 16', '요한복음 3:16'],
      ['요한복음 3 16', '요한복음 3:16'],
      ['요 3 16 18', '요한복음 3:16-18'],
      ['롬 8 28', '로마서 8:28'],
      ['시편 23편', '시편 23'],
      ['Jn 3:16', '요한복음 3:16'],
    ] as const) {
      const result = await session.lookup(request(input, 'gae'), false, true);
      expect(result.result).toMatchObject({
        ok: true,
        value: {ref, translation: LIVE_BIBLE_ID},
      });
      expect(result.suggestions[0]?.resolved?.ref).toBe(ref);
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    session.dispose();
  }
});
it.each([
  {partial: false, id: 'gae'},
  {partial: true, id: 'sample'},
])(
  'uses live translation for an unavailable GAE or incomplete default: partial=$partial',
  async ({partial, id}) => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ok: true, text: async () => response});
    vi.stubGlobal('fetch', fetch);
    const session = setup(partial, false, id);
    try {
      const metadata = await session.lookup(request('하박국', id), false, true);
      expect(metadata.bounds?.bookId).toBe(35);
      expect(fetch).not.toHaveBeenCalled();
      const reply = await session.lookup(
        request('하박국 3:1', id),
        false,
        true,
      );
      expect(reply.result).toMatchObject({
        ok: true,
        value: {translation: LIVE_BIBLE_ID, verses: [{text: 'placeholder'}]},
      });
      expect(fetch).toHaveBeenCalledOnce();
      const cached = await session.lookup(request('하박국 3:1', id), true);
      expect(cached.result).toMatchObject({
        ok: true,
        value: {translation: LIVE_BIBLE_ID},
      });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      session.dispose();
    }
  },
);
it('reports an unavailable edition without fetching a different one', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const session = setup(false, false, 'kjv');
  try {
    const reply = await session.lookup(
      request('요한복음 3:1', 'kjv'),
      false,
      true,
    );
    expect(reply.result).toMatchObject({
      ok: false,
      error: {code: 'translation'},
    });
    expect(reply.effectiveTranslation).toBe('kjv');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    session.dispose();
  }
});
it('preserves a saved partial translation where its book exists', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const session = setup(true);
  try {
    const saved = await session.lookup(request('요한복음 3:1'), true);
    expect(saved.result).toMatchObject({
      ok: true,
      value: {translation: 'sample'},
    });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    session.dispose();
  }
});

it('uses live text for an operator lookup even when an incomplete default contains the book', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue({ok: true, text: async () => response});
  vi.stubGlobal('fetch', fetch);
  const session = setup(true);
  try {
    const reply = await session.lookup(request('요한복음 3:1'), false, true);
    expect(reply.result).toMatchObject({
      ok: true,
      value: {translation: LIVE_BIBLE_ID},
    });
    expect(fetch).toHaveBeenCalledOnce();
  } finally {
    session.dispose();
  }
});

it('keeps a complete configured default for operator lookups', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const session = setup(true, true);
  try {
    const reply = await session.lookup(request('요한복음 3:1'), false, true);
    expect(reply.result).toMatchObject({
      ok: true,
      value: {translation: 'sample'},
    });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    session.dispose();
  }
});
it('resolves the short Habakkuk reference on the live default', async () => {
  const html = `<div id="tdBible1">${Array.from(
    {length: 19},
    (_, index) => `<span><b class="number">${index + 1}</b>placeholder</span>`,
  ).join('')}</div>`;
  const fetch = vi.fn().mockResolvedValue({ok: true, text: async () => html});
  vi.stubGlobal('fetch', fetch);
  const session = setup(false, false, 'gae');
  try {
    expect(
      (await session.lookup(request('합', 'gae'), false, true)).bounds?.bookId,
    ).toBe(35);
    const result = await session.lookup(
      request('합 3:17-19', 'gae'),
      false,
      true,
    );
    expect(result.result).toMatchObject({
      ok: true,
      value: {
        translation: LIVE_BIBLE_ID,
        verses: [{verse: 17}, {verse: 18}, {verse: 19}],
      },
    });
  } finally {
    session.dispose();
  }
});
