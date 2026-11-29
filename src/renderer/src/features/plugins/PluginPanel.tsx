import type {JSX} from 'react';
import type {PluginState} from '@core/schema/plugins/state';
import {Properties} from '@renderer/ui/panels/PropertyRow';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {PluginControl} from './PluginControl';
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
  if (!entry) return null;
  const close = (): void => {
    runPlugin({kind: 'close', key: panel.key}).catch(() => undefined);
  };
  const reason =
    entry.status === 'starting'
      ? PLUGIN_STARTING
      : (entry.reason ?? PLUGIN_UNAVAILABLE);
  return (
    <Dialog
      key={panel.key}
      size="s"
      title={entry.name}
      initialFocus="surface"
      onCancel={close}
      hideClose
      cancelLabel={null}
      primary={{label: '닫기', onSelect: close}}
    >
      {entry.status === 'on' ? (
        <Properties placement="window">
          {panel.rows.map(row => (
            <PluginControl
              key={`${row.id}:${row.kind}`}
              panelKey={panel.key}
              row={row}
            />
          ))}
        </Properties>
      ) : (
        <p role="status" className={styles.note}>
          {reason}
        </p>
      )}
    </Dialog>
  );
}
