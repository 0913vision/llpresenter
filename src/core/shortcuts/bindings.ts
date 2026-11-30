import type {KeyBinding, ShortcutsFile} from '@core/schema/app/shortcuts';
import {
  shortcutCommands,
  type CommandContext,
  type ShortcutCommand,
} from './registry';

const commandsById = new Map(
  shortcutCommands.map(command => [command.id, command]),
);

/**
 * The command with this id, including a per-object command such as one for a
 * theme or macro; undefined for an unknown id.
 */
export function shortcutCommand(id: string): ShortcutCommand | undefined {
  return commandsById.get(id) ?? objectShortcutCommand(id);
}

/** Builds a per-object command without assigning any key to a new object. */
export function objectShortcutCommand(
  id: string,
  name = '',
): ShortcutCommand | undefined {
  const match =
    /^(theme|prop|macro|quick|output\.screen|preview\.focus|timer)\.([0-9a-f-]{36})(?:\.(toggle|reset))?$/.exec(
      id,
    );
  const kind = match?.[1];
  if (kind === undefined || (kind === 'timer') !== (match?.[3] !== undefined)) {
    return undefined;
  }
  const groups: Readonly<Record<string, string>> = {
    theme: '테마',
    prop: '그래픽',
    macro: '매크로',
    quick: '빠른 실행',
    'output.screen': '화면',
    'preview.focus': '미리보기',
    timer: '타이머',
  };
  const group = groups[kind] ?? '';
  return {
    id,
    name: name || group,
    group,
    contexts: ['control'],
    defaults: [],
    priority: 'normal',
    repeat: false,
    output: !id.startsWith('preview.'),
  };
}

/** Two commands that are bound to the same key. */
export interface ShortcutConflict {
  readonly first: string;
  readonly second: string;
  readonly binding: KeyBinding;
}

/** A text key for a binding, such as `ctrl+shift+KeyA`, to compare bindings. */
export function bindingKey(binding: KeyBinding): string {
  return [...binding.mods, binding.code].join('+');
}

/**
 * The keys of a command: the user's own when set, else its defaults, else none.
 */
export function commandBindings(
  id: string,
  overrides: ShortcutsFile['bindings'],
): readonly KeyBinding[] {
  return overrides[id] ?? shortcutCommand(id)?.defaults ?? [];
}

/** The contexts of one key, falling back to the command's contexts. */
export function bindingContexts(
  command: ShortcutCommand,
  binding: KeyBinding,
): readonly CommandContext[] {
  const scoped = command.scopedBindings?.find(
    entry => bindingKey(entry.binding) === bindingKey(binding),
  );
  return scoped?.contexts ?? command.contexts;
}

function contextsOverlap(
  first: readonly CommandContext[],
  second: readonly CommandContext[],
): boolean {
  return (
    first.includes('control') ||
    second.includes('control') ||
    first.some(context => second.includes(context))
  );
}

/** Unchanged defaults precede overrides; stored order retains earlier edits. */
export function shortcutConflicts(
  overrides: ShortcutsFile['bindings'],
): readonly ShortcutConflict[] {
  const owners = new Map<string, ShortcutCommand[]>();
  const conflicts: ShortcutConflict[] = [];
  const changed = Object.keys(overrides).flatMap(id => {
    const command = shortcutCommand(id);
    return command === undefined ? [] : [command];
  });
  const unchanged = shortcutCommands.filter(
    command => !Object.hasOwn(overrides, command.id),
  );
  for (const command of [...unchanged, ...changed]) {
    for (const binding of commandBindings(command.id, overrides)) {
      const key = bindingKey(binding);
      const previous = owners.get(key) ?? [];
      const contexts = bindingContexts(command, binding);
      const first = previous.find(owner =>
        contextsOverlap(bindingContexts(owner, binding), contexts),
      );
      if (first !== undefined) {
        conflicts.push({first: first.id, second: command.id, binding});
      } else {
        owners.set(key, [...previous, command]);
      }
    }
  }
  return conflicts;
}
