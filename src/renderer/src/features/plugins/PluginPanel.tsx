import {useLayoutEffect, useRef, type JSX} from 'react';
import {UiRateLimit} from '@core/plugins';
import type {PluginState} from '@core/schema/plugins/state';
import {
  parsePluginUiMessage,
  pluginPageUrl,
} from '@core/schema/plugins/uiMessage';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {PLUGIN_STARTING, PLUGIN_UNAVAILABLE, runPlugin} from './usePlugins';
import styles from './plugins.module.css';

export function PluginPanel({
  state,
}: {
  readonly state: PluginState;
}): JSX.Element | null {
  const {panel} = state;
  if (!panel) return null;
  const entry = state.entries.find(item => item.key === panel.key);
  if (!entry?.ui || !entry.id) return null;
  const close = (): void => {
    runPlugin({kind: 'close', key: panel.key}).catch(() => undefined);
  };
  const reason =
    entry.status === 'starting'
      ? PLUGIN_STARTING
      : `문제 ${entry.reason ?? PLUGIN_UNAVAILABLE}`;
  return (
    <Dialog
      key={panel.key}
      size="s"
      width={entry.ui.width}
      bodyClassName={styles.controlBody}
      title={entry.name}
      initialFocus="surface"
      onCancel={close}
      hideClose
      cancelLabel={null}
      primary={{label: '닫기', onSelect: close}}
    >
      {entry.status === 'on' ? (
        <PluginFrame
          key={panel.session}
          session={panel.session}
          page={entry.ui.page}
          pluginId={entry.id}
          title={entry.name}
          size={entry.ui}
        />
      ) : (
        <p role="status" className={styles.note}>
          {reason}
        </p>
      )}
    </Dialog>
  );
}

interface FrameProps {
  readonly session: number;
  readonly page: string;
  readonly pluginId: string;
  readonly title: string;
  readonly size: {readonly width: number; readonly height: number};
}

function PluginFrame({
  session,
  page,
  pluginId,
  title,
  size,
}: FrameProps): JSX.Element {
  const element = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    const api = window.llp;
    if (!api) return undefined;
    const rate = new UiRateLimit();
    const receive = (event: MessageEvent<unknown>): void => {
      const source = element.current?.contentWindow;
      if (!source || event.source !== source || event.origin !== 'null') return;
      const now = performance.now();
      const message = rate.accept(now)
        ? parsePluginUiMessage(event.data)
        : null;
      if (message) {
        runPlugin({kind: 'ui', session, message}).catch(() => undefined);
      } else if (rate.shouldWarn(now)) {
        api.log.write({
          level: 'warn',
          message: `Dropped invalid or excess ${pluginId} UI message`,
        });
      }
    };
    window.addEventListener('message', receive);
    const unsubscribe = api.plugins.subscribeUi(value => {
      if (value.session === session) {
        element.current?.contentWindow?.postMessage(value.message, '*');
      }
    });
    return () => {
      unsubscribe();
      window.removeEventListener('message', receive);
    };
  }, [pluginId, session]);

  return (
    <iframe
      ref={element}
      className={styles.frame}
      // NOTE(0913vision): The name is for screen readers only; a title
      // attribute would also float a native tooltip over the plugin's page.
      aria-label={title}
      src={pluginPageUrl(pluginId, page)}
      sandbox="allow-scripts allow-forms"
      tabIndex={0}
      width={size.width}
      height={size.height}
      onLoad={() => {
        runPlugin({kind: 'frame-ready', session}).catch(() => undefined);
      }}
    />
  );
}
