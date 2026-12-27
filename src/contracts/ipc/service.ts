import {
  parseServiceOpenReply,
  parseServiceOpenRequest,
  type ServiceOpenRequest,
  type ServiceOpenResult,
} from '@core/schema/services/serviceOpen';
import {
  parseShowService,
  type ShowService,
} from '@core/schema/services/showService';
import {
  parseBundleOperation,
  parseBundleReply,
  type BundleOperation,
  type BundleReply,
} from '@core/schema/services/bundle';
import {
  parseVersionRequest,
  parseVersionReply,
  type VersionRequest,
  type VersionReply,
} from '@core/schema/services/serviceVersions';
import {push, query, request, type IpcPort} from './endpoint';

/** The calls about the open 예배 순서 as 진행 shows it. */
export const serviceEndpoints = {
  versions: request<VersionRequest, VersionReply>('service:versions', {
    request: parseVersionRequest,
    reply: parseVersionReply,
    refuse: () => ({kind: 'failed'}),
  }),
  bundle: request<BundleOperation, BundleReply>('service:bundle', {
    request: parseBundleOperation,
    reply: parseBundleReply,
    refuse: () => ({kind: 'failed', reason: 'invalid'}),
  }),
  get: query<ShowService | null>('service:get', parseShowService),
  open: request<ServiceOpenRequest, ServiceOpenResult>('service:open', {
    request: parseServiceOpenRequest,
    reply: (value, sent) => parseServiceOpenReply(sent.serviceId, value),
    refuse: () => ({ok: false, error: {reason: 'failed'}}),
  }),
  changed: push<ShowService | null>('service:changed', parseShowService),
};

/** The open 예배 순서 part of `window.llp`. */
export function serviceApi(port: IpcPort) {
  return {
    /**
     * Reads the open 예배 순서 as 진행 shows it, or `null` when none is open.
     * It waits while the main process reads the data at launch. Rejects, after
     * logging, when the call fails or the answer is malformed, so a failed
     * read is never taken for "no 예배 순서".
     */
    versions: port.request(serviceEndpoints.versions),
    bundle: port.request(serviceEndpoints.bundle),
    get: port.query(serviceEndpoints.get),
    /** Saves the current service and opens another; a changed service returns output to standby. */
    open: port.request(serviceEndpoints.open),
    /**
     * Calls the listener when the open 예배 순서 changes, or another one opens.
     *
     * @returns A function that removes the listener. Always call it.
     */
    subscribe: port.subscribe(serviceEndpoints.changed),
  };
}

/** The open 예배 순서 part of `window.llp` as the renderer sees it. */
export type ServiceApi = ReturnType<typeof serviceApi>;
