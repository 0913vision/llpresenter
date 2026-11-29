import {app} from 'electron';
import type {Foundation} from './foundation';
import type {ControlOwner} from './controlOwner';
import {RemoteBridge} from '../remote/bridge';
import {RemoteApplication} from '../remote/application';
import {RemoteServer} from '../remote/server';
import {afterLaunchReady} from '../remote/readiness';

/** Follows the remote preference and closes the server on shutdown. */
export function registerRemote(
  foundation: Foundation,
  control: ControlOwner,
): () => void {
  const {data, store, log, problems} = foundation;
  const bridge = new RemoteBridge(control, log);
  let server: RemoteServer | undefined;
  let stopSettings: (() => void) | undefined;
  let stopped = false;
  let generation = 0;
  let selected = '';
  let media: Awaited<typeof data.media> = null;
  data.media
    .then(value => {
      media = value;
    })
    .catch((error: unknown) => log.warn('remote media unavailable', error));
  const stopWaiting = afterLaunchReady(
    foundation.launchIdle.ready,
    () => {
      data.settings
        .then(settings => {
          if (settings === null || stopped) return;
          const update = (): void => {
            const wanted = settings.preferences().remote;
            const key = `${wanted.enabled}:${wanted.port}`;
            if (key === selected) return;
            selected = key;
            const current = ++generation;
            server?.close();
            server = undefined;
            if (!wanted.enabled) return;
            const port = new RemoteApplication({
              settings,
              store,
              bridge,
              app: {name: app.getName(), version: app.getVersion()},
              audioTitle: () =>
                media
                  ?.get()
                  .value.items.find(
                    item => item.id === store.state.layers.audio?.mediaId,
                  )?.name ?? null,
              log,
            });
            const next = new RemoteServer(port);
            server = next;
            next
              .listen(wanted.port)
              .then(() => {
                if (stopped || current !== generation) next.close();
              })
              .catch((error: unknown) => {
                next.close();
                if (stopped || current !== generation) return;
                server = undefined;
                log.warn('remote server could not listen', error);
                problems.feed.report({kind: 'remote-port-failed'});
                const doc = settings.get('preferences');
                if (doc.name !== 'preferences' || doc.access !== 'editable') {
                  return;
                }
                data
                  .applySettingsEdit({
                    type: 'settings.update',
                    name: 'preferences',
                    baseRevision: doc.revision,
                    value: {
                      ...doc.value,
                      remote: {...doc.value.remote, enabled: false},
                    },
                  })
                  .catch((reason: unknown) =>
                    log.error('could not disable remote server', reason),
                  );
              });
          };
          stopSettings = settings.subscribe(document => {
            if (document.name === 'preferences') update();
          });
          update();
        })
        .catch((error: unknown) =>
          log.error('could not start remote control', error),
        );
    },
    error => log.error('could not wait for remote control readiness', error),
  );
  return () => {
    stopped = true;
    stopWaiting();
    generation++;
    stopSettings?.();
    server?.close();
    bridge.dispose();
  };
}
