import {logFailure} from '@renderer/platform/logFailure';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {MediaDocument} from '@core/schema/media/mediaEdit';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {subscribeMediaDocument} from '@renderer/features/media/subscribeMediaDocument';
import {MEDIA_LOAD_FAILED} from '@renderer/features/media/mediaEdits';

/** Which tab reads the media, and how it tells that the read failed. */
const READERS = {
  audio: {
    key: 'audio:load',
    log: 'Could not load audio playlists',
    title: '오디오 재생목록을 불러오지 못했습니다.',
  },
  prop: {
    key: 'prop:load',
    log: 'Could not load prop media',
    title: '그래픽 이미지를 불러오지 못했습니다.',
  },
  macro: {
    key: 'macro:media',
    log: 'Could not load macro media',
    title: MEDIA_LOAD_FAILED,
  },
} as const;

/** The media document as it changes, or null until it was read. */
export function useMediaDocument(
  onProblem: ((notice: Notice) => void) | undefined,
  reader: keyof typeof READERS | null,
): MediaDocument | null {
  const [document, setDocument] = useState<MediaDocument | null>(null);
  if (reader === null && document !== null) setDocument(null);
  const report = useRef(onProblem);
  useLayoutEffect(() => {
    report.current = onProblem;
  });
  useEffect(() => {
    const api = window.llp;
    if (!api || reader === null) return undefined;
    const {key, log, title} = READERS[reader];
    return subscribeMediaDocument(api.media, setDocument, (cause: unknown) => {
      logFailure(api, log, cause);
      report.current?.(warningNotice(key, title));
    });
  }, [reader]);
  return document;
}
