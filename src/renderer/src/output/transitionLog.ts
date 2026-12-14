import type {LlpApi} from '@contracts/ipc/api';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import {parseScreenId} from '@core/schema/common/ids';
import type {RendererLogEntry} from '@core/schema/app/ipcPayloads';

/** Reports when a window begins and settles a slide animation. */
export function startTransitionLog(
  write: LlpApi['log']['write'],
  screen: string,
  effect: SlideTransition,
): (() => void) | undefined {
  const id = parseScreenId(screen);
  if (!id.ok || effect.kind === 'none') return;
  const start = performance.now();
  const {kind, sec} = effect;
  const details = {
    screen: id.value,
    kind,
    ...(kind === 'push' || kind === 'wipe' ? {dir: effect.dir ?? 'left'} : {}),
    set: Math.round(sec * 1000),
  };
  const report = (
    transition: NonNullable<RendererLogEntry['transition']>,
  ): void => {
    try {
      write({level: 'info', message: 'output window transition', transition});
    } catch (error) {
      console.error('Could not report the output window transition', error);
    }
  };
  report({...details, type: 'transitioning'});
  return () => {
    report({
      ...details,
      type: 'transitioned',
      taken: Math.round(performance.now() - start),
      frames: null,
      late: null,
    });
  };
}
