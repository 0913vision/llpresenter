import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  bindingContexts,
  commandBindings,
  shortcutCommand,
  matchesBinding,
  PhysicalModifiers,
  sourceSlideCode,
  commandPressAction,
  type ShortcutFocus,
  type CommandContext,
  type CommandPriority,
} from '@core/shortcuts';
import type {KeyBinding} from '@core/schema/app/shortcuts';
import {commandBindingStore} from './commandBindings';
import {commitDraftBeforeShortcut} from '../fields/commitDraft';
import {modalStack} from '../popups/modalStack';
import {SHORTCUT_RECORDING_SELECTOR} from './shortcutRecording';
import {isColumnDragActive} from '../panels/columnDrag';
import {focusedControlOwnsKey, isInside, isTextField} from './keyOwnership';

/** A command the window's keys can run, and when it takes them. */
export interface WindowShortcut {
  readonly id: string;
  /** Native editing keys owned by a control, outside the configurable key map. */
  readonly fixedBindings?: readonly KeyBinding[];
  readonly context?: CommandContext;
  /** This handler takes undo and redo from its own text fields. */
  readonly ownsTextHistory?: true;
  /** Takes the command only when no focused control owns it. */
  readonly fallback?: true;
  readonly when?: (event: KeyboardEvent) => boolean;
  /**
   * Why the command cannot do anything right now (nothing to undo), shown as
   * the reason on its menu row. Keys ignore it.
   */
  readonly unavailable?: (event: KeyboardEvent) => string | undefined;
  readonly run: (event: KeyboardEvent) => unknown;
}

interface ShortcutOwner {
  readonly commands: () => readonly WindowShortcut[];
  /** Every handler, including those whose key the operator cleared. */
  readonly all: () => readonly WindowShortcut[];
  readonly blocked: () => boolean;
}

/**
 * Whether the commands below are on screen. A workspace that stays built while
 * another one shows keeps only its window-wide commands.
 */
export const CommandScope = createContext<'visible' | 'hidden'>('visible');

function isWindowWide({id}: WindowShortcut): boolean {
  return shortcutCommand(id)?.contexts.includes('control') === true;
}

const owners = new Set<ShortcutOwner>();
const historyListeners = new Set<() => void>();

/** Notifies toolbar controls when a history command's state changes. */
export function subscribeHistoryCommands(listener: () => void): () => void {
  historyListeners.add(listener);
  return () => historyListeners.delete(listener);
}

function historyChanged(): void {
  for (const listener of historyListeners) listener();
}

/**
 * Every registered command handler, in the order a key tries them: the
 * focused part's first, the window's fallbacks last.
 */
export function registeredHandlers(): Iterable<WindowShortcut> {
  return inFocusOrder([...owners].flatMap(owner => owner.all()));
}

function* inFocusOrder(handlers: readonly WindowShortcut[]) {
  for (const handler of handlers) {
    if (!handler.fallback) yield handler;
  }
  for (const handler of handlers) {
    if (handler.fallback) yield handler;
  }
}
const modifiers = new PhysicalModifiers();
let composing = false;
let dragging = false;
let dragGeneration = 0;
let pointer: {id: number; x: number; y: number; dragged: boolean} | null = null;
let takenSpace = false;
const POINTER_DRAG_THRESHOLD_PX = 4;

function surfaceOwnsKeys(event: KeyboardEvent): boolean {
  return (
    isColumnDragActive() ||
    dragging ||
    pointer?.dragged === true ||
    modalStack.isOpen ||
    [
      ...document.querySelectorAll(
        '[role="menu"], [role="dialog"], [role="alertdialog"]',
      ),
    ].some(surface => surface.closest('[inert]') === null) ||
    isInside(event.target, '[data-command-dragging="true"]')
  );
}

function shortcutFocus(event: KeyboardEvent): ShortcutFocus {
  if (isInside(event.target, SHORTCUT_RECORDING_SELECTOR)) return 'recording';
  if (surfaceOwnsKeys(event)) return 'surface';
  if (isTextField(event)) return 'text';
  if (focusedControlOwnsKey(event)) return 'control';
  return 'global';
}

/** Whether an input method owns the current key event. */
export function isInputMethodKey(event: KeyboardEvent): boolean {
  return (
    composing ||
    event.isComposing ||
    event.key === 'Process' ||
    modifiers.isInputMethod(event)
  );
}

/**
 * The workspace on screen (show, prep or screens), read from the layout so a
 * key and a menu row see the same one; none before the layout draws.
 */
export function currentWorkspace(): string | null | undefined {
  return document
    .querySelector('[data-workspace-layout]')
    ?.getAttribute('data-workspace-layout');
}

/**
 * Whether a handler's command works in the workspace on screen: commands of
 * the whole window, of that workspace, or of the handler's own part.
 */
export function fitsWorkspace(
  handler: WindowShortcut,
  workspace: string | null | undefined,
  binding?: KeyBinding,
): boolean {
  const spec = shortcutCommand(handler.id);
  return (
    workspace === undefined ||
    workspace === null ||
    spec === undefined ||
    (binding === undefined
      ? spec.contexts
      : bindingContexts(spec, binding)
    ).some(
      context =>
        context === 'control' ||
        context === workspace ||
        context === handler.context,
    )
  );
}

/** Ignore a presenter's Shift F5 in 진행. */
function isShowShiftF5(
  event: KeyboardEvent,
  workspace: string | null | undefined,
): boolean {
  return (
    workspace === 'show' &&
    event.code === 'F5' &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey
  );
}

/** Whether the key is still being composed by an input method. */
function composingKey(event: KeyboardEvent): boolean {
  return composing || event.isComposing || event.key === 'Process';
}

/** The slide a 슬라이드 command opens by its key, or null for other commands. */
function slideCodeOf(id: string): string | null {
  return id.startsWith('slide.') ? id.slice('slide.'.length) : null;
}

/** One key press, as every handler is asked about it. */
interface Press {
  readonly event: KeyboardEvent;
  readonly tier: CommandPriority;
  readonly focus: ShortcutFocus;
  readonly workspace: string | null | undefined;
  readonly overrides: ReturnType<typeof commandBindingStore.get>;
  readonly conflicts: ReturnType<typeof commandBindingStore.conflicts>;
}

/** Whether the key is one of the handler's keys, as the user set them. */
function pressesHandlerKey(handler: WindowShortcut, press: Press): boolean {
  const {event} = press;
  const slideCode = slideCodeOf(handler.id);
  if (slideCode !== null) {
    return (
      fitsWorkspace(handler, press.workspace) &&
      sourceSlideCode(event) === slideCode
    );
  }
  const bindings =
    handler.fixedBindings ?? commandBindings(handler.id, press.overrides);
  return bindings.some(
    binding =>
      matchesBinding(event, binding) &&
      fitsWorkspace(handler, press.workspace, binding),
  );
}

/** Whether another command had this key first, and keeps it. */
function keptByEarlierCommand(handler: WindowShortcut, press: Press): boolean {
  return press.conflicts.some(
    conflict =>
      conflict.second === handler.id &&
      matchesBinding(press.event, conflict.binding),
  );
}

/**
 * What a key press does with one handler: runs it, takes the key without
 * running it, or passes it to the next handler.
 */
function pressAction(
  handler: WindowShortcut,
  press: Press,
): 'run' | 'consume' | 'pass' {
  const {event} = press;
  const spec = shortcutCommand(handler.id);
  if (
    ('llpOutput' in event &&
      event.llpOutput === true &&
      spec?.output !== true &&
      slideCodeOf(handler.id) === null) ||
    (spec?.priority ?? 'normal') !== press.tier ||
    !pressesHandlerKey(handler, press) ||
    handler.when?.(event) === false ||
    keptByEarlierCommand(handler, press)
  ) {
    return 'pass';
  }
  return commandPressAction({
    event,
    priority: press.tier,
    focus: press.focus,
    composing: composingKey(event),
    repeat: spec?.repeat ?? false,
    textHistoryOwner:
      (handler.ownsTextHistory === true ||
        handler.context === 'song' ||
        handler.context === 'screens') &&
      (handler.id === 'edit.undo' || handler.id === 'edit.redo'),
    textAllowed: spec?.textAllowed ?? true,
    live: spec?.output ?? true,
    workspace: press.workspace,
  });
}

/** Dispatches registered commands after the focus owner has taken its keys. */
export function dispatchShortcut(
  event: KeyboardEvent,
  handlers: readonly WindowShortcut[],
  priority: 'capture' | 'bubble',
): void {
  if (
    event.defaultPrevented ||
    isInside(event.target, '[data-inline-rename]') ||
    isInside(event.target, SHORTCUT_RECORDING_SELECTOR) ||
    modifiers.isInputMethod(event)
  ) {
    return;
  }
  const workspace = currentWorkspace();
  if (isShowShiftF5(event, workspace)) {
    event.preventDefault();
    return;
  }
  const tiers: readonly CommandPriority[] =
    priority === 'capture' ? ['clear', 'zoom'] : ['normal'];
  const pressed: Omit<Press, 'tier'> = {
    event,
    focus: shortcutFocus(event),
    workspace,
    overrides: commandBindingStore.get(),
    conflicts: commandBindingStore.conflicts(),
  };
  for (const tier of tiers) {
    for (const handler of inFocusOrder(handlers)) {
      const action = pressAction(handler, {...pressed, tier});
      if (action === 'pass') continue;
      executeShortcut({
        event,
        handler,
        tier,
        action,
        composing: composingKey(event),
      });
      return;
    }
  }
}

function executeShortcut({
  event,
  handler,
  tier,
  action,
  composing,
}: {
  readonly event: KeyboardEvent;
  readonly handler: WindowShortcut;
  readonly tier: CommandPriority;
  readonly action: 'run' | 'consume';
  readonly composing: boolean;
}): void {
  event.preventDefault();
  if (tier === 'zoom') event.stopPropagation();
  if (event.code === 'Space') takenSpace = true;
  if (action === 'consume') return;
  const report = (error: unknown): void => {
    const api = window.llp;
    if (api === undefined) {
      console.error('Shortcut command failed:', handler.id, error);
      return;
    }
    api.log.write({
      level: 'error',
      message: 'Shortcut command failed',
      detail: `${handler.id}: ${String(error)}`,
    });
  };
  try {
    if (!composing && handler.context !== 'song') {
      commitDraftBeforeShortcut(event.target);
    }
    Promise.resolve(handler.run(event)).catch(report);
  } catch (error) {
    report(error);
  }
}

function keyDown(event: KeyboardEvent, priority: 'capture' | 'bubble'): void {
  if (priority === 'capture') {
    modifiers.press(event.code);
    if (event.code === 'Space' && !event.repeat) takenSpace = false;
  }
  const handlers = [...owners].flatMap(owner =>
    owner.blocked() && priority === 'bubble' ? [] : owner.commands(),
  );
  dispatchShortcut(event, handlers, priority);
}

function reset(): void {
  composing = false;
  dragging = false;
  dragGeneration++;
  pointer = null;
  takenSpace = false;
  modifiers.reset();
}

function listen(): () => void {
  const capture = (event: KeyboardEvent): void => keyDown(event, 'capture');
  const bubble = (event: KeyboardEvent): void => keyDown(event, 'bubble');
  const up = (event: KeyboardEvent): void => {
    modifiers.release(event.code);
    if (event.code === 'Space' && takenSpace) {
      event.preventDefault();
      takenSpace = false;
    }
  };
  const startComposition = (): void => {
    composing = true;
  };
  const endComposition = (): void => {
    composing = false;
  };
  const startDrag = (event: DragEvent): void => {
    dragging = true;
    const generation = ++dragGeneration;
    // NOTE(0913vision): Chromium can run microtasks before dragstart reaches
    // its target. Check in a later task; cancelled drags never send dragend.
    setTimeout(() => {
      if (event.defaultPrevented && generation === dragGeneration) endDrag();
    }, 0);
  };
  const endDrag = (): void => {
    dragging = false;
    dragGeneration++;
    pointer = null;
  };
  const down = (event: PointerEvent): void => {
    if (event.button === 0) {
      pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragged: false,
      };
    }
  };
  const move = (event: PointerEvent): void => {
    if (pointer?.id === event.pointerId) {
      pointer.dragged ||=
        Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >
        POINTER_DRAG_THRESHOLD_PX;
    }
  };
  const endPointer = (): void => {
    pointer = null;
  };
  const cancelPointer = (event: KeyboardEvent): void => {
    if (event.code === 'Escape') endDrag();
  };
  const releasePointer = (): void => {
    endDrag();
  };
  window.addEventListener('keydown', capture, true);
  window.addEventListener('keydown', bubble);
  window.addEventListener('keydown', cancelPointer, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('compositionstart', startComposition, true);
  window.addEventListener('compositionend', endComposition, true);
  window.addEventListener('dragstart', startDrag, true);
  window.addEventListener('dragend', endDrag, true);
  window.addEventListener('drop', endDrag, true);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', releasePointer, true);
  window.addEventListener('pointercancel', endPointer, true);
  window.addEventListener('lostpointercapture', endPointer, true);
  window.addEventListener('blur', reset);
  return () => {
    reset();
    window.removeEventListener('keydown', capture, true);
    window.removeEventListener('keydown', bubble);
    window.removeEventListener('keydown', cancelPointer, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('compositionstart', startComposition, true);
    window.removeEventListener('compositionend', endComposition, true);
    window.removeEventListener('dragstart', startDrag, true);
    window.removeEventListener('dragend', endDrag, true);
    window.removeEventListener('drop', endDrag, true);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', releasePointer, true);
    window.removeEventListener('pointercancel', endPointer, true);
    window.removeEventListener('lostpointercapture', endPointer, true);
    window.removeEventListener('blur', reset);
  };
}

let stop: (() => void) | undefined;

/** Registers callbacks without installing another window key dispatcher. */
export function useCommandShortcuts(
  handlers: readonly WindowShortcut[],
  blocked: () => boolean = () => false,
): void {
  const bindings = useSyncExternalStore(
    commandBindingStore.subscribe,
    commandBindingStore.get,
  );
  const scope = use(CommandScope);
  const active = scope === 'visible' ? handlers : handlers.filter(isWindowWide);
  const enabled = active.filter(
    handler =>
      handler.id.startsWith('slide.') ||
      (handler.fixedBindings?.length ?? 0) > 0 ||
      commandBindings(handler.id, bindings).length > 0,
  );
  const commands = useEffectEvent(() => enabled);
  const latest = useRef(active);
  useEffect(() => {
    latest.current = active;
    if (
      handlers.some(
        handler => handler.id === 'edit.undo' || handler.id === 'edit.redo',
      )
    ) {
      historyChanged();
    }
  });
  const all = (): readonly WindowShortcut[] => latest.current;
  const isBlocked = useEffectEvent(blocked);
  useEffect(() => {
    const owner: ShortcutOwner = {commands, all, blocked: isBlocked};
    owners.add(owner);
    stop ??= listen();
    return () => {
      owners.delete(owner);
      historyChanged();
      if (owners.size === 0) {
        stop?.();
        stop = undefined;
      }
    };
  }, []);
}
