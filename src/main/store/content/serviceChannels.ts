import {InTurn} from '@core/common/inTurn';
import {serviceEndpoints} from '@contracts/ipc/service';
import {isOutputPage} from '../../base/renderers/page';
import {serviceForOutput} from './serviceForOutput';
import type {
  ServiceOpenRefusal,
  ServiceOpenRequest,
  ServiceOpenResult,
} from '@core/schema/services/serviceOpen';
import {IpcHost} from '../../base/ipcHost';
import type {Logger} from '../../base/log';
import type {AppConfigFile} from '../locations/appConfigFile';
import type {ContentStore} from './contentStore';
import type {OpenServiceFeed} from './openServiceFeed';

/**
 * What a switch of the open 예배 순서 uses: the content store to open it in, and
 * the feed that publishes it.
 */
export interface ServiceSession {
  readonly content: Pick<ContentStore, 'openService'> &
    Partial<Pick<ContentStore, 'versions'>>;
  readonly feed: Pick<OpenServiceFeed, 'current' | 'refresh'>;
}

/**
 * How many switches of the open 예배 순서 may wait at once. One more is refused as
 * busy.
 */
export const MAX_PENDING_SERVICE_SWITCHES = 16;

function refused(reason: ServiceOpenRefusal): ServiceOpenResult {
  return {ok: false, error: {reason}};
}

interface ServiceSwitchOptions {
  readonly appConfig: Pick<AppConfigFile, 'setLastServiceId' | 'flush'>;
  readonly log: Logger;
  readonly onServiceChanged: () => void;
}

/** Opens one 예배 순서 after another, in the order they were asked for. */
class ServiceSwitches {
  private readonly line = new InTurn();
  private pending = 0;

  constructor(private readonly options: ServiceSwitchOptions) {}

  /** Settles once every accepted switch has ended. */
  ended(): Promise<void> {
    return this.line.idle();
  }

  async open(
    session: ServiceSession,
    request: ServiceOpenRequest,
  ): Promise<ServiceOpenResult> {
    const {log} = this.options;
    if (this.pending >= MAX_PENDING_SERVICE_SWITCHES) {
      log.warn('too many pending service switches', {
        pending: this.pending,
        limit: MAX_PENDING_SERVICE_SWITCHES,
      });
      return refused('busy');
    }
    this.pending++;
    return this.line.run(async (): Promise<ServiceOpenResult> => {
      try {
        return await this.switchTo(session, request);
      } catch (error) {
        log.error('could not open a service', error);
        return refused('failed');
      } finally {
        this.pending--;
      }
    });
  }

  private async switchTo(
    {content, feed}: ServiceSession,
    {serviceId}: ServiceOpenRequest,
  ): Promise<ServiceOpenResult> {
    const {log, onServiceChanged} = this.options;
    const previousId = feed.current()?.id;
    const changed = await content.openService(serviceId, () => {
      feed.refresh();
      return Promise.resolve();
    });
    if (!changed.ok) {
      log.warn('could not open a service', changed.error);
      return refused(
        changed.error.reason === 'not-found' ? 'missing' : 'failed',
      );
    }
    if (previousId !== serviceId) onServiceChanged();
    await this.remember(serviceId);
    feed.refresh();
    const opened = feed.current();
    return opened === null ? refused('failed') : {ok: true, value: opened};
  }

  private async remember(serviceId: ServiceOpenRequest['serviceId']) {
    const {appConfig, log} = this.options;
    try {
      appConfig.setLastServiceId(serviceId);
      await appConfig.flush();
    } catch (error: unknown) {
      log.error('could not remember the open service', error);
    }
  }
}

/** Answers the reads of the open 예배 순서 and the switches to another one. */
export function registerServiceChannels(
  loading: Promise<ServiceSession | null>,
  appConfig: ServiceSwitchOptions['appConfig'],
  {
    log,
    onServiceChanged = () => undefined,
  }: {
    readonly log: Logger;
    readonly onServiceChanged?: (() => void) | undefined;
  },
) {
  const ipc = new IpcHost(log);
  const switches = new ServiceSwitches({appConfig, log, onServiceChanged});
  let disposed = false;
  let closing: Promise<void> | null = null;
  const ready = loading.catch((error: unknown) => {
    log.error('could not open service channels', error);
    return null;
  });
  ipc.query(serviceEndpoints.get, async ({contents}) => {
    const opened = await ready;
    if (disposed || opened === null) return null;
    opened.feed.refresh();
    const service = opened.feed.current();
    return isOutputPage(contents) ? serviceForOutput(service) : service;
  });
  ipc.request(serviceEndpoints.versions, async (request, {contents}) => {
    const opened = await ready;
    if (
      disposed ||
      isOutputPage(contents) ||
      opened?.content.versions === undefined
    ) {
      return {kind: 'failed'};
    }
    return opened.content.versions(request);
  });
  ipc.request(serviceEndpoints.open, async (request, {contents}) => {
    if (isOutputPage(contents)) return refused('failed');
    const opened = await ready;
    return disposed || opened === null
      ? refused('failed')
      : switches.open(opened, request);
  });
  return {
    /** Stops answering, and waits for the switches that were accepted. */
    dispose: (): Promise<void> => {
      disposed = true;
      ipc.close();
      closing ??= switches.ended();
      return closing;
    },
  };
}
