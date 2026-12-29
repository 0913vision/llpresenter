import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {useThemes} from '@renderer/platform/documents/themes';
import {afterEach, expect, it, onTestFinished, vi} from 'vitest';
import type {
  KnownMacroAction,
  MacroActionKind,
} from '@core/schema/tools/macros';
import {
  MacroActionDialog,
  type MacroActionChoices,
} from '@renderer/features/tools/macros/editor/MacroActionDialog';

const id = '00000000-0000-4000-8000-000000000001';
const target = {id, name: '대상 가'};
const screens = [{id, name: '회중 화면', kind: 'audience'}] as const;
const kinds: readonly MacroActionKind[] = [
  'media',
  'prop',
  'audio',
  'audioPlaylist',
  'timer',
  'macro',
];
const choices: MacroActionChoices = Object.fromEntries(
  kinds.map(kind => [kind, [target]]),
);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(kinds)('requires a valid target for %s and builds its action', kind => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  render(
    <MacroActionDialog
      editing={false}
      kind={kind}
      choices={choices}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  const done = screen.getByRole('button', {name: '추가'});
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '대상'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
  if (kind === 'timer') {
    fireEvent.click(screen.getByRole('button', {name: '동작'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: '처음으로'}));
  }
  fireEvent.click(done);
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0]?.[0].kind).toBe(kind);
  if (kind === 'timer') {
    expect(save).toHaveBeenCalledWith({
      kind: 'timer',
      timer: id,
      operation: 'reset',
    });
  }
});

it('supports a clear action and audio stop without a target', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  const view = render(
    <MacroActionDialog
      editing={false}
      kind="clearAll"
      choices={{}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  expect(screen.getByText('모두 지우기')).toBeDefined();
  fireEvent.click(screen.getByRole('button', {name: '추가'}));
  expect(save).toHaveBeenCalledWith({kind: 'clearAll'});
  view.rerender(
    <MacroActionDialog
      editing={false}
      key="audio"
      kind="audio"
      choices={{}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '동작'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '정지'}));
  fireEvent.click(screen.getByRole('button', {name: '추가'}));
  expect(save).toHaveBeenLastCalledWith({kind: 'audio', operation: 'stop'});
});

it('can clear one prop without treating it as a layer', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  render(
    <MacroActionDialog
      editing={false}
      kind="clearLayer"
      choices={{clearLayer: [{...target, clearTarget: 'prop'}]}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '대상'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
  fireEvent.click(screen.getByRole('button', {name: '추가'}));
  expect(save).toHaveBeenCalledWith({kind: 'clearLayer', prop: id});
});

it.each([false, true])(
  'uses the action screens when editing is %s',
  editing => {
    const {targetDefaults} = useThemes.getState();
    onTestFinished(() => useThemes.setState({targetDefaults}));
    useThemes.setState({
      targetDefaults: {...targetDefaults, macro: ['audience']},
    });
    const save = vi.fn();
    render(
      <MacroActionDialog
        editing={editing}
        kind="message"
        choices={{message: [{...target, text: '안내'}]}}
        initial={
          editing ? {kind: 'message', target: id, targets: 'all'} : undefined
        }
        screens={screens}
        locked={false}
        onCancel={vi.fn()}
        onSave={save}
      />,
    );
    if (!editing) {
      fireEvent.click(screen.getByRole('button', {name: '대상'}));
      fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
    }
    fireEvent.click(
      screen.getByRole('button', {name: editing ? '확인' : '추가'}),
    );
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({targets: editing ? 'all' : [id]}),
    );
  },
);

it('requires message blanks and at least one selected screen', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  render(
    <MacroActionDialog
      editing={false}
      kind="message"
      choices={{message: [{...target, blanks: ['이름'], text: '{이름}'}]}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '대상'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
  const done = screen.getByRole('button', {name: '추가'});
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(screen.getByRole('textbox', {name: '이름'}), {
    target: {value: '안내'},
  });
  const targets = screen.getByRole('group', {name: '보낼 화면'});
  for (const box of within(targets).getAllByRole('checkbox')) {
    fireEvent.click(box);
  }
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(within(targets).getByRole('checkbox', {name: '회중 화면'}));
  fireEvent.click(done);
  expect(save).toHaveBeenCalledWith({
    kind: 'message',
    template: id,
    values: {이름: '안내'},
    targets: 'all',
    duration: null,
  });
});

it('blocks a removed choice and locks all draft controls during save', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  const view = render(
    <MacroActionDialog
      editing={false}
      kind="prop"
      choices={choices}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '대상'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
  view.rerender(
    <MacroActionDialog
      editing={false}
      kind="prop"
      choices={{}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  expect(
    screen.getByRole('button', {name: '추가'}).getAttribute('aria-disabled'),
  ).toBe('true');
  view.rerender(
    <MacroActionDialog
      editing={false}
      kind="prop"
      choices={{}}
      screens={screens}
      locked
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  expect(
    screen.getByRole('button', {name: '동작'}).getAttribute('aria-disabled'),
  ).toBe('true');
  expect(
    screen.getByRole('button', {name: '대상'}).getAttribute('aria-disabled'),
  ).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: '추가'}));
  expect(save).not.toHaveBeenCalled();
});

it('handles prototype-named blanks and rejects oversized expanded messages', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  render(
    <MacroActionDialog
      editing={false}
      kind="message"
      choices={{
        message: [
          {
            ...target,
            blanks: ['constructor', '__proto__'],
            text: '{constructor}{constructor}{__proto__}',
          },
        ],
      }}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '대상'}));
  fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
  const done = screen.getByRole('button', {name: '추가'});
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(screen.getByRole('textbox', {name: 'constructor'}), {
    target: {value: 'a'.repeat(2000)},
  });
  fireEvent.change(screen.getByRole('textbox', {name: '__proto__'}), {
    target: {value: 'b'},
  });
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(screen.getByRole('textbox', {name: 'constructor'}), {
    target: {value: 'a'.repeat(1999)},
  });
  fireEvent.click(done);
  expect(save).toHaveBeenCalledOnce();
});

it.each(['', '  \n\t '])(
  'blocks a message whose expanded text is blank',
  text => {
    const save = vi.fn<(action: KnownMacroAction) => void>();
    render(
      <MacroActionDialog
        editing={false}
        kind="message"
        choices={{message: [{...target, text}]}}
        screens={screens}
        locked={false}
        onCancel={() => undefined}
        onSave={save}
      />,
    );
    fireEvent.click(screen.getByRole('button', {name: '대상'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: '대상 가'}));
    const done = screen.getByRole('button', {name: '추가'});
    expect(done.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(done);
    expect(save).not.toHaveBeenCalled();
  },
);

it('preserves an existing clear transition when the dialog saves', () => {
  const save = vi.fn<(action: KnownMacroAction) => void>();
  render(
    <MacroActionDialog
      editing
      kind="clearAll"
      initial={{kind: 'clearAll', transition: {fade: true, durationMs: 1200}}}
      choices={{}}
      screens={screens}
      locked={false}
      onCancel={() => undefined}
      onSave={save}
    />,
  );
  expect(screen.getByRole('dialog', {name: '동작 수정'})).toBeDefined();
  fireEvent.click(screen.getByRole('button', {name: '확인'}));
  expect(save).toHaveBeenCalledWith({
    kind: 'clearAll',
    transition: {fade: true, durationMs: 1200},
  });
});
