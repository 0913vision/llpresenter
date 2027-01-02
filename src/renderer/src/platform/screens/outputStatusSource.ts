import {followLatest} from '@core/common/followLatest';
import type {OutputStatuses} from '@core/schema/live/outputStatus';
import type {LlpApi} from '@contracts/ipc/api';

interface Listener {
  readonly apply: (statuses: OutputStatuses) => void;
  readonly failed: (cause: unknown) => void;
}

interface Feed {
  readonly listeners: Set<Listener>;
  stop: () => void;
  current?: {readonly statuses: OutputStatuses} | {readonly cause: unknown};
}

const feeds = new WeakMap<LlpApi['output'], Feed>();

/** Share one status read and push feed among the views of a control window. */
export function followOutputStatuses(
  output: LlpApi['output'],
  listener: Listener,
): () => void {
  let feed = feeds.get(output);
  if (feed === undefined) {
    const listeners = new Set<Listener>();
    const next: Feed = {listeners, stop: () => undefined};
    next.stop = followLatest(
      {read: output.getStatus, subscribe: output.subscribeStatus},
      {
        apply: statuses => {
          next.current = {statuses};
          for (const item of listeners) item.apply(statuses);
        },
        failed: cause => {
          next.current = {cause};
          for (const item of listeners) item.failed(cause);
        },
      },
    );
    feeds.set(output, next);
    feed = next;
  }
  feed.listeners.add(listener);
  if (feed.current !== undefined) {
    if ('statuses' in feed.current) listener.apply(feed.current.statuses);
    else listener.failed(feed.current.cause);
  }
  const active = feed;
  return () => {
    if (!active.listeners.delete(listener) || active.listeners.size > 0) return;
    feeds.delete(output);
    active.stop();
  };
}
