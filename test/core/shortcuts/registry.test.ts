import {describe, expect, it} from 'vitest';
import {parseShortcuts} from '@core/schema/app/shortcuts';
import {
  bindingContexts,
  commandBindings,
  shortcutCommand,
  shortcutConflicts,
} from '@core/shortcuts/bindings';
import {shortcutCommands} from '@core/shortcuts/registry';
import {
  editsText,
  matchesBinding,
  PhysicalModifiers,
  sourceSlideCode,
  type PhysicalKeyPress,
} from '@core/shortcuts/matching';
import {shortcutNames, shortcutPress} from '@core/shortcuts/keys';

it('registers standby with clear priority and preserves saved bindings', () => {
  expect(shortcutCommand('item.stop')).toMatchObject({
    name: '대기 화면',
    defaults: [{code: 'F1', mods: []}],
    contexts: ['control'],
    output: true,
    priority: 'clear',
    repeat: false,
  });
  expect(
    commandBindings('item.stop', {'item.stop': [{code: 'F8', mods: []}]}),
  ).toEqual([{code: 'F8', mods: []}]);
  expect(commandBindings('item.stop', {'item.stop': []})).toEqual([]);
});

it('keeps theme commands assignable without a default', () => {
  expect(
    shortcutCommand('theme.00000000-0000-4000-8000-000000000001'),
  ).toMatchObject({group: '테마', defaults: []});
});

it('keeps moving a row while Alt+Up or Alt+Down is held, as an editing key does, and runs live commands once per press', () => {
  expect(shortcutCommand('list.moveUp')?.repeat).toBe(true);
  expect(shortcutCommand('list.moveDown')?.repeat).toBe(true);
  expect(shortcutCommand('show.next')?.repeat).toBe(false);
});

function press(overrides: Partial<PhysicalKeyPress> = {}): PhysicalKeyPress {
  return {
    code: 'KeyC',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    isComposing: false,
    repeat: false,
    getModifierState: () => false,
    ...overrides,
  };
}

describe('shortcut registry', () => {
  it.each([
    ['clear.all', 'F2'],
    ['clear.slide', 'F3'],
    ['clear.media', 'F4'],
    ['clear.prop', 'F5'],
    ['clear.audio', 'F6'],
    ['clear.message', 'F7'],
  ])('defaults %s to %s', (id, code) => {
    expect(commandBindings(id, {})).toEqual([{code, mods: []}]);
  });

  it('assigns Alt 1–0 to recent passages only in the Bible finder', () => {
    for (let index = 1; index <= 10; index += 1) {
      const id = `bible.recent${index}`;
      const key = [{code: `Digit${index % 10}`, mods: ['alt']}] as const;
      expect(shortcutCommand(id)?.contexts).toEqual(['bibleFinder']);
      expect(commandBindings(id, {})).toEqual(key);
      expect(shortcutConflicts({'show.next': key})).toEqual([]);
    }
  });
  it('reports shared keys between recent passages in the Bible finder', () => {
    const binding = {code: 'Digit1', mods: ['alt']} as const;
    expect(shortcutConflicts({'bible.recent2': [binding]})).toEqual([
      {first: 'bible.recent1', second: 'bible.recent2', binding},
    ]);
  });
  it.each([
    ['workspace.show', 'Digit1', 'KeyS'],
    ['workspace.prep', 'Digit2', 'KeyR'],
    ['workspace.library', 'Digit3', undefined],
    ['workspace.themes', 'Digit4', undefined],
  ])('assigns and accepts the numbered default for %s', (id, code, alias) => {
    const binding = {code, mods: ['ctrl']};
    expect(commandBindings(id, {})).toEqual(
      alias === undefined
        ? [binding]
        : [binding, {code: alias, mods: ['ctrl']}],
    );
    expect(shortcutPress(press({code, ctrlKey: true}))).toEqual({
      kind: 'record',
      binding,
    });
  });
  it.each(['output.audience', 'output.stage'])(
    'leaves %s unassigned and reports a saved key that conflicts with a default',
    id => {
      expect(shortcutCommand(id)?.defaults).toEqual([]);
      const binding = {code: 'Digit1', mods: ['ctrl']} as const;
      const overrides = {[id]: [binding]};
      expect(commandBindings(id, overrides)).toEqual([binding]);
      expect(shortcutConflicts(overrides)).toEqual([
        {first: 'workspace.show', second: id, binding},
      ]);
    },
  );
  it('uses the configured context for a scoped key and command contexts for other keys', () => {
    const show = shortcutCommand('workspace.show');
    if (show === undefined) throw new Error('Missing workspace.show');
    expect(bindingContexts(show, {code: 'KeyS', mods: ['ctrl']})).toEqual([
      'show',
      'prep',
    ]);
    expect(bindingContexts(show, {code: 'Digit1', mods: ['ctrl']})).toEqual([
      'control',
    ]);
    expect(
      bindingContexts(show, {code: 'KeyS', mods: ['ctrl', 'shift']}),
    ).toEqual(['control']);
  });
  it('opens the service picker with Ctrl O in every control workspace', () => {
    expect(shortcutCommand('service.switcher')).toMatchObject({
      name: '예배 열기',
      defaults: [{code: 'KeyO', mods: ['ctrl']}],
      contexts: ['control'],
      output: false,
      repeat: false,
    });
  });
  it('offers seven assignable panel commands without default keys or output', () => {
    const panels = shortcutCommands.filter(command =>
      command.id.startsWith('panel.'),
    );
    expect(panels.map(command => command.name)).toEqual([
      '예배 순서로',
      '슬라이드로',
      '빠른 실행으로',
      '미리보기로',
      '지우기로',
      '진행 도구로',
      '미디어로',
    ]);
    for (const command of panels) {
      expect(command).toMatchObject({
        defaults: [],
        contexts: ['show'],
        output: false,
      });
      const binding = [{code: 'F8', mods: []}] as const;
      expect(commandBindings(command.id, {[command.id]: binding})).toEqual(
        binding,
      );
    }
  });
  it.each([
    ['service.revealLibrary', 'KeyL', ['show', 'prep']],
    ['service.revealLive', 'KeyE', ['show']],
    ['bible.splitEdit', 'KeyT', ['show', 'prep']],
  ])(
    'assigns %s without taking keys from a text field',
    (id, code, contexts) => {
      expect(shortcutCommand(id)).toMatchObject({
        contexts,
        textAllowed: false,
        defaults: [{code, mods: ['ctrl']}],
      });
    },
  );
  it('keeps unique IDs and schema-valid current defaults without conflicts', () => {
    expect(new Set(shortcutCommands.map(command => command.id)).size).toBe(
      shortcutCommands.length,
    );
    const parsed = parseShortcuts(
      JSON.stringify({
        format: 'llsettings.shortcuts',
        schemaVersion: 1,
        bindings: Object.fromEntries(
          shortcutCommands.map(command => [command.id, command.defaults]),
        ),
      }),
      'shortcuts.json',
    );
    expect(parsed.ok && parsed.value.dropped).toEqual([]);
    expect(shortcutConflicts({})).toEqual([]);
    expect(commandBindings('tools.messages', {})).toEqual([
      {code: 'KeyM', mods: ['ctrl']},
    ]);
    expect(commandBindings('editor.newSlide', {})).toEqual([
      {code: 'KeyM', mods: ['ctrl']},
      {code: 'KeyN', mods: ['ctrl', 'shift']},
    ]);
  });

  it('overrides or removes defaults while preserving unrelated unknown IDs', () => {
    const bindings = {
      'workspace.prep': [{code: 'F8', mods: []}],
      'show.next': [],
      'future.command': [{code: 'F11', mods: []}],
    } as const;
    expect(commandBindings('workspace.prep', bindings)).toEqual(
      bindings['workspace.prep'],
    );
    expect(commandBindings('show.next', bindings)).toEqual([]);
    expect(commandBindings('workspace.show', bindings)).toEqual([
      {code: 'Digit1', mods: ['ctrl']},
      {code: 'KeyS', mods: ['ctrl']},
    ]);
    expect(commandBindings('future.command', bindings)).toEqual(
      bindings['future.command'],
    );
  });

  it('finds overlapping contexts and all zoom aliases, but permits disjoint owners', () => {
    expect(
      shortcutConflicts({
        'workspace.prep': [{code: 'NumpadAdd', mods: ['ctrl']}],
      }),
    ).toContainEqual({
      first: 'ui.zoomIn',
      second: 'workspace.prep',
      binding: {code: 'NumpadAdd', mods: ['ctrl']},
    });
    expect(
      shortcutConflicts({'show.next': [{code: 'Enter', mods: ['ctrl']}]}),
    ).toEqual([]);
  });

  it('formats physical Windows names without using layout characters', () => {
    expect(
      shortcutNames({code: 'KeyC', mods: ['ctrl', 'alt', 'shift']}),
    ).toEqual(['Ctrl', 'Alt', 'Shift', 'C']);
    expect(shortcutNames({code: 'ArrowRight', mods: []})).toEqual(['→']);
    expect(shortcutNames({code: 'PageDown', mods: []})).toEqual(['Page Down']);
  });

  it('keeps the earlier stored override when two new bindings conflict', () => {
    const key = [{code: 'F8', mods: []}] as const;
    expect(
      shortcutConflicts({'workspace.prep': key, 'workspace.screens': key}),
    ).toEqual([
      {first: 'workspace.prep', second: 'workspace.screens', binding: key[0]},
    ]);
    expect(
      shortcutConflicts({'workspace.screens': key, 'workspace.prep': key}),
    ).toEqual([
      {first: 'workspace.screens', second: 'workspace.prep', binding: key[0]},
    ]);
  });
});

describe('physical matching', () => {
  it('uses only the code and exact modifiers, rejecting Meta and AltGraph', () => {
    const binding = {code: 'KeyC', mods: ['ctrl']} as const;
    expect(matchesBinding(press({ctrlKey: true}), binding)).toBe(true);
    for (const event of [
      press(),
      press({ctrlKey: true, shiftKey: true}),
      press({ctrlKey: true, metaKey: true}),
      press({ctrlKey: true, code: ''}),
      press({ctrlKey: true, getModifierState: name => name === 'AltGraph'}),
    ]) {
      expect(matchesBinding(event, binding)).toBe(false);
    }
  });

  it('keeps Korean right modifiers with the IME and clears held state on blur', () => {
    const modifiers = new PhysicalModifiers();
    modifiers.press('AltRight');
    expect(modifiers.isInputMethod(press({altKey: true}))).toBe(true);
    modifiers.press('AltLeft');
    expect(modifiers.isInputMethod(press({altKey: true}))).toBe(false);
    modifiers.release('AltLeft');
    modifiers.release('AltRight');
    modifiers.press('ControlRight');
    expect(modifiers.isInputMethod(press({ctrlKey: true}))).toBe(true);
    modifiers.reset();
    expect(modifiers.isInputMethod(press({ctrlKey: true}))).toBe(false);
  });

  it('normalizes only unmodified source digits with Num Lock on', () => {
    expect(
      sourceSlideCode(
        press({code: 'Numpad3', getModifierState: name => name === 'NumLock'}),
      ),
    ).toBe('Digit3');
    expect(sourceSlideCode(press({code: 'Numpad3'}))).toBeNull();
    expect(sourceSlideCode(press({isComposing: true}))).toBeNull();
    expect(sourceSlideCode(press({ctrlKey: true}))).toBeNull();
    expect(sourceSlideCode(press())).toBe('KeyC');
  });

  it('leaves field editing combinations native', () => {
    expect(
      editsText(press({ctrlKey: true, shiftKey: true, code: 'KeyV'})),
    ).toBe(true);
    expect(editsText(press({ctrlKey: true, code: 'ArrowLeft'}))).toBe(true);
    expect(editsText(press({ctrlKey: true, code: 'KeyM'}))).toBe(false);
  });
});

it('adds the PowerPoint bindings after existing keys without taking show navigation', () => {
  const ctrl = ['ctrl'];
  const shifted = ['ctrl', 'shift'];
  expect(commandBindings('edit.duplicate', {})).toEqual([
    {code: 'KeyD', mods: ctrl},
    {code: 'KeyD', mods: shifted},
  ]);
  for (const [step, end, code] of [
    ['list.moveUp', 'list.moveFirst', 'ArrowUp'],
    ['list.moveDown', 'list.moveLast', 'ArrowDown'],
  ] as const) {
    expect(commandBindings(step, {})).toEqual([
      {code, mods: ['alt']},
      {code, mods: ctrl},
    ]);
    expect(commandBindings(end, {})).toEqual([{code, mods: shifted}]);
    const command = shortcutCommand(step);
    if (!command) throw new Error('Missing move command');
    expect(bindingContexts(command, {code, mods: ['ctrl']})).toEqual([
      'prep',
      'song',
      'library',
    ]);
  }
  expect(shortcutConflicts({})).toEqual([]);
});
