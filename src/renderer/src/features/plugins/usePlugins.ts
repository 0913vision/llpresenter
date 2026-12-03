import {useEffect, useState} from 'react';
import type {CommandReply} from '@core/schema/plugins/messages';
import type {PluginCommand, PluginState} from '@core/schema/plugins/state';
import {logFailure} from '@renderer/platform/logFailure';

export const PLUGIN_STARTING = '플러그인을 시작하는 중입니다.';
export const PLUGIN_UNAVAILABLE = '플러그인을 사용할 수 없습니다.';

const EMPTY: PluginState = {entries: [], panel: null};

export function usePlugins(): PluginState {
  const [state, setState] = useState(EMPTY);
  useEffect(() => {
    const api = window.llp?.plugins;
    if (!api) return undefined;
    let current = true;
    let received = false;
    const unsubscribe = api.subscribe(value => {
      received = true;
      if (current) setState(value);
    });
    void api.state().then(
      value => {
        if (current && !received) setState(value);
      },
      (cause: unknown) => {
        logFailure(window.llp, 'Could not read the plugin state', cause);
      },
    );
    return () => {
      current = false;
      unsubscribe();
    };
  }, []);
  return state;
}

/**
 * Sends a command to the plugins and never rejects: a failed request comes
 * back as an `error` reply, and its cause goes to the app log.
 */
export async function runPlugin(command: PluginCommand): Promise<CommandReply> {
  try {
    return (
      (await window.llp?.plugins.command(command)) ?? {
        error: PLUGIN_UNAVAILABLE,
      }
    );
  } catch (cause) {
    logFailure(
      window.llp,
      `Could not run the plugin command ${command.kind}`,
      cause,
    );
    return {error: '플러그인 작업을 완료하지 못했습니다.'};
  }
}
