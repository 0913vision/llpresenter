import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {isComposingKey} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {
  rovingTarget,
  type RovingMove,
} from '@renderer/ui/lists/selection/roving';
import {modalStack} from '@renderer/ui/popups/modalStack';
import {SHORTCUT_RECORDING_SELECTOR} from '@renderer/ui/keys/shortcutRecording';

const KEY_MOVES: Readonly<Record<string, RovingMove>> = {
  ArrowRight: 'next',
  ArrowLeft: 'previous',
  Home: 'first',
  End: 'last',
};

/** How the menu bar moves between its menus with the keys and the pointer. */
export interface MenuBarNavigation<Name extends string> {
  /** Props that make a menu button one stop of the bar. */
  readonly stopProps: (name: Name) => {
    readonly tabIndex: 0 | -1;
    readonly ref: (element: HTMLButtonElement | null) => void;
    readonly onFocus: () => void;
  };
  /** Moves focus along the bar; `false` when the key is not a move. */
  readonly onBarKey: (name: Name, event: KeyboardEvent) => boolean;
  /** The trigger of the enabled menu next to `name`, going `step` places. */
  readonly neighbor: (name: Name, step: 1 | -1) => Name;
  readonly elementOf: (name: Name) => HTMLButtonElement | null;
  /** Puts focus on the first menu, as Alt and F10 do. */
  readonly focusBar: () => void;
}

/**
 * Makes a row of menu buttons one Tab stop, as the WAI-ARIA menubar pattern
 * and Windows menu bars do: ← and → move between the menus, Home and End go
 * to the ends, and Tab leaves the bar from the menu that was last focused.
 */
export function useMenuBarNavigation<Name extends string>(
  names: readonly Name[],
  isEnabled: (name: Name) => boolean = () => true,
): MenuBarNavigation<Name> {
  const [stop, setStop] = useState<Name | undefined>(undefined);
  const elements = useRef(new Map<Name, HTMLButtonElement>());
  const refs = useRef(
    new Map<Name, (element: HTMLButtonElement | null) => void>(),
  );
  const enabled = names.map(isEnabled);
  // NOTE(0913vision): The Tab stop falls back to the first menu that can take
  // focus, so a disabled menu never leaves the bar out of reach of Tab.
  const stopIndex = stop === undefined ? -1 : names.indexOf(stop);
  const current =
    stopIndex >= 0 && enabled[stopIndex] === true
      ? stop
      : names[enabled.findIndex(Boolean)];
  const refOf = (name: Name): ((element: HTMLButtonElement | null) => void) => {
    const known = refs.current.get(name);
    if (known !== undefined) return known;
    const created = (element: HTMLButtonElement | null): void => {
      if (element === null) elements.current.delete(name);
      else elements.current.set(name, element);
    };
    refs.current.set(name, created);
    return created;
  };
  const elementOf = useCallback(
    (name: Name) => elements.current.get(name) ?? null,
    [],
  );
  const neighbor = (name: Name, step: 1 | -1): Name => {
    const target = rovingTarget(
      enabled,
      names.indexOf(name),
      step === 1 ? 'next' : 'previous',
    );
    return (target === undefined ? undefined : names[target]) ?? name;
  };
  return {
    stopProps: name => ({
      tabIndex: name === current ? 0 : -1,
      ref: refOf(name),
      onFocus: () => setStop(name),
    }),
    onBarKey: (name, event) => {
      if (hasModifier(event) || isComposingKey(event.nativeEvent)) return false;
      const move = KEY_MOVES[event.key];
      if (move === undefined) return false;
      const target = rovingTarget(enabled, names.indexOf(name), move);
      if (target === undefined) return false;
      const next = names[target];
      if (next === undefined) return false;
      event.preventDefault();
      elements.current.get(next)?.focus();
      return true;
    },
    neighbor,
    elementOf,
    focusBar: () => {
      const first = names[enabled.findIndex(Boolean)];
      if (first !== undefined) elements.current.get(first)?.focus();
    },
  };
}

/**
 * Alt pressed and released alone, and F10, focus the menu bar (spec 10, the
 * 메뉴 막대 row; `MenuBar` README). A held pointer button, a button change,
 * a wheel turn or another key cancels Alt's menu action.
 */
export function useMenuBarEntryKeys(focusBarNow: () => void): void {
  const armed = useRef(false);
  const focusBar = useEffectEvent(focusBarNow);
  useEffect(() => {
    const pressedPointers = new Set<number>();
    const blocked = (event: globalThis.KeyboardEvent): boolean =>
      modalStack.isOpen ||
      isComposingKey(event) ||
      (event.target instanceof Element &&
        event.target.closest(SHORTCUT_RECORDING_SELECTOR) !== null);
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Alt' && !event.repeat) {
        armed.current =
          pressedPointers.size === 0 &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.metaKey &&
          !blocked(event);
        return;
      }
      armed.current = false;
      if (
        event.key === 'F10' &&
        !event.defaultPrevented &&
        !hasModifier(event) &&
        !blocked(event)
      ) {
        event.preventDefault();
        focusBar();
      }
    };
    const onKeyUp = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Alt') return;
      const wasArmed = armed.current;
      armed.current = false;
      if (!wasArmed || event.defaultPrevented) return;
      event.preventDefault();
      focusBar();
    };
    const disarm = (): void => {
      armed.current = false;
    };
    const onPointerDown = (event: PointerEvent): void => {
      pressedPointers.add(event.pointerId);
      disarm();
    };
    const onPointerEnd = (event: PointerEvent): void => {
      pressedPointers.delete(event.pointerId);
      disarm();
    };
    const onBlur = (): void => {
      pressedPointers.clear();
      disarm();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('wheel', disarm, {capture: true, passive: true});
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
      window.removeEventListener('wheel', disarm, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
