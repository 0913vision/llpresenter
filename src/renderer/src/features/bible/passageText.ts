import {useEffect, useState} from 'react';
import type {BiblePassage} from '@core/schema/bible/biblePassage';
import type {
  BibleLookupPassage,
  BibleLookupReply,
} from '@core/schema/bible/bibleLookup';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';

type Reference = Pick<BiblePassage, 'translation' | 'ref'>;

const texts = new Map<string, Promise<BibleLookupReply | null>>();

/** Shares the read with previews, retaining the reason for an explicit request. */
export function passageReply({
  translation,
  ref,
}: Reference): Promise<BibleLookupReply | null> {
  const api = window.llp;
  if (api === undefined) return Promise.resolve(null);
  const key = `${translation}:${ref}`;
  let text = texts.get(key);
  if (text === undefined) {
    // NOTE(0913vision): A passage that could not be read is read again.
    const unread = (): null => {
      texts.delete(key);
      return null;
    };
    text = withinLookupTimeout(() =>
      api.bible.lookup({translation, input: ref}),
    ).then(
      reply => {
        if (!reply.result.ok) unread();
        return reply;
      },
      (error: unknown) => {
        console.error('Could not read a Bible passage', error);
        return unread();
      },
    );
    texts.set(key, text);
  }
  return text;
}

/** What a passage says in its translation; null when it can't be read. */
export async function passageText(
  reference: Reference,
): Promise<BibleLookupPassage | null> {
  const reply = await passageReply(reference);
  return reply?.result.ok ? reply.result.value : null;
}

/** The text of the passage of an item, once it is read. */
export function usePassageText(
  passage: Reference | undefined,
): BibleLookupPassage | null {
  const translation = passage?.translation;
  const ref = passage?.ref;
  const key = `${translation}:${ref}`;
  const [read, setRead] = useState<{
    readonly key: string;
    readonly text: BibleLookupPassage | null;
  }>({key: '', text: null});
  useEffect(() => {
    if (translation === undefined || ref === undefined) return undefined;
    let current = true;
    passageText({translation, ref}).then(
      text => {
        if (current) setRead({key, text});
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [translation, ref, key]);
  return read.key === key ? read.text : null;
}
