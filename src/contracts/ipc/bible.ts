import {
  parseBibleIndex,
  parseBibleIndexRequest,
  parseBibleLookupReply,
  parseBibleLookupRequest,
  type BibleIndex,
  type BibleIndexRequest,
  type BibleLookupReply,
  type BibleLookupRequest,
} from '@core/schema/bible/bibleLookup';
import {
  parseBibleSearchRequest,
  parseBibleSearchReply,
  type BibleSearchReply,
  type BibleSearchRequest,
} from '@core/schema/bible/bibleSearch';
import {query, request, type IpcPort} from './endpoint';
import {parseAvailableBibleTranslations} from '@core/schema/bible/bible';

/** The Bible calls between windows and main. */
export const bibleEndpoints = {
  translations: query(
    'bible:translations:get',
    parseAvailableBibleTranslations,
  ),
  search: request<BibleSearchRequest, BibleSearchReply>('bible:search', {
    request: parseBibleSearchRequest,
    reply: (value, sent) => parseBibleSearchReply(sent, value),
  }),
  lookup: request<BibleLookupRequest, BibleLookupReply>('bible:lookup', {
    request: parseBibleLookupRequest,
    reply: (value, sent) => parseBibleLookupReply(sent, value),
  }),
  index: request<BibleIndexRequest, BibleIndex>('bible:index', {
    request: parseBibleIndexRequest,
    reply: (value, sent) => parseBibleIndex(sent, value),
  }),
};

/** The Bible part of `window.llp`. */
export function bibleApi(port: IpcPort) {
  return {
    search: port.request(bibleEndpoints.search),
    getTranslations: port.query(bibleEndpoints.translations),
    /** Resolves offline text and book suggestions without changing live output. */
    lookup: port.request(bibleEndpoints.lookup),
    /** The verse counts of every book in one translation, to keep. */
    getIndex: port.request(bibleEndpoints.index),
  };
}

/** The Bible part of `window.llp` as the renderer sees it. */
export type BibleApi = ReturnType<typeof bibleApi>;

/**
 * The one call of the Bible part that looks up a passage, for code that needs
 * nothing else.
 */
export type BibleLookupApi = Pick<BibleApi, 'lookup'> &
  Partial<Pick<BibleApi, 'getIndex'>>;
