import type {WebContentsPaintEventParams} from 'electron';
import type {WindowAction} from '@contracts/ipc/window';

/**
 * How the app's windows open. `offscreen` is for UI tests and soak runs: every
 * window draws into memory and never appears, takes focus, goes full screen,
 * stays on top, or shows in the taskbar, so a test never puts a window on the
 * user's screen.
 */
export type WindowMode = 'normal' | 'offscreen';

/** The environment variable that turns on {@link WindowMode} `offscreen`. */
export const TEST_WINDOWS_VARIABLE = 'LLP_TEST_WINDOWS';

const OFFSCREEN_VALUE = 'offscreen';

/** The window options that `offscreen` adds to a window's own options. */
export interface WindowTestOptions {
  readonly show?: false;
  readonly skipTaskbar?: true;
  readonly webPreferences?: {
    readonly offscreen: {readonly useSharedTexture: true};
  };
}

/**
 * Packaged apps ignore test mode except in the explicit GitHub installer smoke.
 */
export function windowModeFrom(
  env: NodeJS.ProcessEnv,
  isPackaged: boolean,
): WindowMode {
  if (
    isPackaged &&
    !(env.GITHUB_ACTIONS === 'true' && env.LLP_INSTALLER_SMOKE === '1')
  ) {
    return 'normal';
  }
  return env[TEST_WINDOWS_VARIABLE] === OFFSCREEN_VALUE
    ? 'offscreen'
    : 'normal';
}

/** A hidden drawing surface with no native frame for Windows to resize. */
export function offscreenWindowOptions() {
  return {
    show: false,
    skipTaskbar: true,
    frame: false,
    thickFrame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
  } as const;
}

/**
 * The extra window options of a window mode: none for `normal`, and a hidden
 * window outside the taskbar that paints to a shared texture for `offscreen`.
 */
export function windowTestOptions(mode: WindowMode): WindowTestOptions {
  switch (mode) {
    case 'normal':
      return {};
    case 'offscreen':
      return {
        ...offscreenWindowOptions(),
        webPreferences: {offscreen: {useSharedTexture: true}},
      };
  }
}

type FrameListener = (event: WebContentsPaintEventParams) => void;

interface FrameSource {
  on(event: 'paint', listener: FrameListener): void;
  once(event: 'destroyed', listener: () => void): void;
  removeListener(event: 'paint', listener: FrameListener): void;
}

/** Releases unused test frames immediately, without copying them into bitmaps. */
export function discardTestFrames(
  contents: FrameSource,
  mode: WindowMode,
): void {
  if (mode !== 'offscreen') return;
  // NOTE(0913vision): Bitmap frames retain large native allocations until GC.
  // Shared textures keep rendering active without copying each frame to main.
  const discard: FrameListener = ({texture}) => texture?.release();
  contents.on('paint', discard);
  contents.once('destroyed', () => contents.removeListener('paint', discard));
}

/**
 * Whether the control window's title bar may run the action in this mode.
 * Minimizing or maximizing shows a hidden window, so an offscreen window only
 * closes.
 */
export function allowsWindowAction(
  mode: WindowMode,
  action: WindowAction,
): boolean {
  return mode === 'normal' || action === 'close';
}
