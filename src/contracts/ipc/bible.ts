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
  parseBibleAiRequest,
  parseBibleAiCancel,
  parseBibleAiCancelled,
  parseBibleAiIndex,
  parseBibleAiState,
  type BibleAiRequest,
} from '@core/schema/bible/bibleAi';
import {query, request, type IpcPort} from './endpoint';
import {parseAvailableBibleTranslations} from '@core/schema/bible/bible';

/** The Bible calls between windows and main. */
export const bibleEndpoints = {
  translations: query(
    'bible:translations:get',
    parseAvailableBibleTranslations,
  ),
  lookup: request<BibleLookupRequest, BibleLookupReply>('bible:lookup', {
    request: parseBibleLookupRequest,
    reply: (value, sent) => parseBibleLookupReply(sent, value),
  }),
  index: request<BibleIndexRequest, BibleIndex>('bible:index', {
    request: parseBibleIndexRequest,
    reply: (value, sent) => parseBibleIndex(sent, value),
  }),
  chooseBoundary: request<BibleAiRequest, number>('bible:choose-boundary', {
    request: parseBibleAiRequest,
    reply: parseBibleAiIndex,
  }),
  cancelBoundary: request('bible:cancel-boundary', {
    request: parseBibleAiCancel,
    reply: parseBibleAiCancelled,
  }),
  llmStatus: query('bible:llm-status:get', parseBibleAiState),
};

/** The Bible part of `window.llp`. */
export function bibleApi(port: IpcPort) {
  return {
    getTranslations: port.query(bibleEndpoints.translations),
    /** Resolves offline text and book suggestions without changing live output. */
    lookup: port.request(bibleEndpoints.lookup),
    /** The verse counts of every book in one translation, to keep. */
    getIndex: port.request(bibleEndpoints.index),
    /** Rejects on unavailable AI or a failed request; the verse uses rules. */
    chooseBoundary: port.request(bibleEndpoints.chooseBoundary),
    /** Cancels this window's active and waiting work for the lookup ID. */
    cancelBoundary: port.request(bibleEndpoints.cancelBoundary),
    getLlmStatus: port.query(bibleEndpoints.llmStatus),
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
