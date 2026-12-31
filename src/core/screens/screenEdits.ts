import {freeName} from '@core/common/freeName';
import {KIND_NAMES} from './screens';
import {
  NDI_DEFAULT_SOURCE_NAME,
  type Screen,
} from '@core/schema/screens/screens';
import {NAME_LIMIT} from '@core/schema/common/primitives';

/** The most the 가장자리 여백 may be, in percent (spec 10, "Screens"). */
export const EDGE_MARGIN_MAX = 20;

/** How far the 위치 미세 조정 may move the picture each way, in pixels. */
export const OFFSET_LIMIT = 200;

/** The sizes a capture window offers. */
export const CAPTURE_RESOLUTIONS = [
  {width: 1920, height: 1080},
  {width: 1280, height: 720},
  {width: 3840, height: 2160},
] as const;

/**
 * A partial change to a screen. `offset` changes only the fields it names, and
 * a `null` message style returns the screen to 기본.
 */
export type ScreenChange = Partial<
  Omit<Screen, 'id' | 'offset' | 'messageStyleId' | 'messageSize'>
> & {
  readonly offset?: Partial<NonNullable<Screen['offset']>>;
  /** `null` returns the screen to the built-in 기본 style. */
  /** Clear the override to use the size of the selected style or stage band. */
  readonly messageSize?: number | null;
  readonly messageStyleId?: NonNullable<Screen['messageStyleId']> | null;
};

/** Why a screen name can't be saved, or `undefined` when it can. */
export type NameProblem = 'empty' | 'long' | 'taken';

function withMessageStyle(
  screen: Screen,
  messageStyleId: ScreenChange['messageStyleId'],
): Screen {
  if (messageStyleId === undefined) return screen;
  const {messageStyleId: _replaced, ...others} = screen;
  return messageStyleId === null ? others : {...others, messageStyleId};
}

/** The name a new screen of this kind gets, with a number when it is taken. */
export function defaultScreenName(
  kind: Screen['kind'],
  screens: ReadonlyArray<Pick<Screen, 'name'>>,
): string {
  const base = `새 ${KIND_NAMES[kind]} 화면`;
  const names = new Set(screens.map(screen => screen.name.trim()));
  return freeName(base, names, number => `${base} (${number})`);
}

/**
 * Why a screen can't be deleted: a kind keeps at least one screen. Undefined
 * when the kind has another screen.
 */
export function lastOfKind(
  screens: ReadonlyArray<Pick<Screen, 'kind'>>,
  target: Pick<Screen, 'kind'>,
): string | undefined {
  return screens.filter(screen => screen.kind === target.kind).length > 1
    ? undefined
    : `마지막 ${KIND_NAMES[target.kind]} 화면은 삭제할 수 없습니다.`;
}

function isDefaultName(kind: Screen['kind'], name: string): boolean {
  const base = `새 ${KIND_NAMES[kind]} 화면`;
  const trimmed = name.trim();
  return (
    trimmed.startsWith(base) && /^( \(\d+\))?$/.test(trimmed.slice(base.length))
  );
}

/**
 * The screens with the change applied to the screen with this id. Other
 * screens and unknown fields stay as they are.
 */
export function changeScreen(
  screens: readonly Screen[],
  id: string,
  change: ScreenChange,
): readonly Screen[] {
  const target = screens.find(screen => screen.id === id);
  if (
    target &&
    change.kind &&
    change.kind !== target.kind &&
    lastOfKind(screens, target)
  ) {
    return screens;
  }
  if (
    change.ndi?.sourceName &&
    screens.some(
      screen =>
        screen.id !== id &&
        screen.method === 'ndi' &&
        (screen.ndi?.sourceName ?? NDI_DEFAULT_SOURCE_NAME).trim() ===
          change.ndi?.sourceName?.trim(),
    )
  ) {
    return screens;
  }
  return screens.map(screen => {
    if (screen.id !== id) return screen;
    const {offset, messageStyleId, messageSize, ...fields} = change;
    const kind = fields.kind;
    const renamed =
      kind !== undefined &&
      kind !== screen.kind &&
      fields.name === undefined &&
      isDefaultName(screen.kind, screen.name);
    const nextKind = kind ?? screen.kind;
    let method = fields.method ?? screen.method;
    if (nextKind === 'broadcast' && method !== 'ndi' && method !== 'capture') {
      method = 'capture';
    }
    if (nextKind !== 'broadcast' && method === 'ndi') method = 'window';
    const usedNames = new Set(
      screens
        .filter(other => other.id !== id && other.method === 'ndi')
        .map(other => other.ndi?.sourceName ?? NDI_DEFAULT_SOURCE_NAME),
    );
    let sourceName = screen.ndi?.sourceName ?? NDI_DEFAULT_SOURCE_NAME;
    if (method === 'ndi' && screen.method !== 'ndi') {
      sourceName = freeName(
        NDI_DEFAULT_SOURCE_NAME,
        usedNames,
        number => `${NDI_DEFAULT_SOURCE_NAME} (${number})`,
      );
    }
    const {messageSize: previousSize, ...base} = withMessageStyle(
      screen,
      messageStyleId,
    );
    const size = messageSize === undefined ? previousSize : messageSize;
    const updated = {
      ...base,
      ...(size == null ? {} : {messageSize: size}),
      ...fields,
      method,
      ...(method === 'ndi' && screen.method !== 'ndi'
        ? {ndi: {...screen.ndi, sourceName}}
        : {}),
      ...(renamed
        ? {
            name: defaultScreenName(
              kind,
              screens.filter(other => other.id !== id),
            ),
          }
        : {}),
    };
    return offset === undefined
      ? updated
      : {...updated, offset: {x: 0, y: 0, ...screen.offset, ...offset}};
  });
}

/** A name must not be empty and must not be another item's name. */
export function nameProblem(
  name: string,
  items: ReadonlyArray<{readonly id: string; readonly name: string}>,
  id: string,
): NameProblem | undefined {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  if (trimmed.length > NAME_LIMIT) return 'long';
  const taken = items.some(
    screen => screen.id !== id && screen.name.trim() === trimmed,
  );
  return taken ? 'taken' : undefined;
}

/** 항상 위 defaults off when the screen has no explicit setting. */
export function alwaysOnTopOf(screen: Screen): boolean {
  return screen.alwaysOnTop ?? false;
}

/** 연결이 끊기면 when the screen sets none. */
export function onDisconnectOf(screen: Screen): 'window' | 'off' {
  return screen.onDisconnect ?? 'window';
}
