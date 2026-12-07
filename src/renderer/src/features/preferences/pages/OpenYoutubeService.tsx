import {useEffect, useState, type ReactNode} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {ServiceDocument} from '@core/schema/services/contentDocuments';
import {logFailure} from '@renderer/platform/logFailure';

interface OpenServiceProps {
  readonly children: (document: ServiceDocument | null) => ReactNode;
}

/** Supplies the current service document and follows edits and service switches. */
export function OpenYoutubeService({children}: OpenServiceProps): ReactNode {
  const [openId, setOpenId] = useState<string | null>(null);
  const api = window.llp;
  useEffect(() => {
    if (api === undefined) return undefined;
    return followLatest(
      {read: api.service.get, subscribe: api.service.subscribe},
      {
        apply: open => setOpenId(open?.id ?? null),
        failed: error =>
          logFailure(api, 'Could not read the open service', error),
      },
    );
  }, [api]);
  return openId === null ? (
    children(null)
  ) : (
    <OpenServiceDocument key={openId} id={openId}>
      {children}
    </OpenServiceDocument>
  );
}

function OpenServiceDocument({
  id,
  children,
}: OpenServiceProps & {readonly id: string}): ReactNode {
  const api = window.llp;
  const [document, setDocument] = useState<ServiceDocument | null>(null);
  useEffect(() => {
    if (api === undefined) return undefined;
    return followLatest(
      {
        read: () => api.services.get(id),
        subscribe: apply =>
          api.services.subscribe(change => {
            if (change.serviceId === id) apply(change.document);
          }),
      },
      {
        apply: setDocument,
        failed: error =>
          logFailure(api, 'Could not read the service document', error),
      },
    );
  }, [api, id]);
  return children(document);
}
