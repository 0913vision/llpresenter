import {emptyLiveState} from '@core/schema/live/live';
import {renderHook} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as clearState from '@renderer/session/show/clear';
import {useClearKeys} from '@renderer/features/presentation/keyboard/clearKeys';
import {commandBindingStore} from '@renderer/ui/keys/commandBindings';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {useLive} from '@renderer/session/live';

function press(
  code: string,
  options: KeyboardEventInit = {},
  target: Element = document.body,
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code,
    key: 'Unidentified',
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

function appendTo(tag: string, attributes: Record<string, string> = {}) {
  const element = document.body.appendChild(document.createElement(tag));
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  return element;
}

beforeEach(() => {
  vi.spyOn(clearState, 'clearLayer').mockImplementation(() => undefined);
  vi.spyOn(clearState, 'undoClear').mockImplementation(() => undefined);
});

afterEach(() => {
  commandBindingStore.set({});
  useLive.setState({state: null});
  delete window.llp;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('useClearKeys F1 to F7', () => {
  let stop: () => void = () => undefined;
  beforeEach(() => {
    stop = renderHook(() => useClearKeys()).unmount;
  });
  afterEach(() => stop());

  it('sends a standby toggle on each F1 press from a focused text field', () => {
    const send = vi.fn();
    window.llp = mockLlpApi({live: {send}});
    useLive.setState({
      state: {
        ...emptyLiveState(),
        item: {id: 'item', kind: 'song', source: 'service'},
      },
    });
    appendTo('section', {'data-workspace-layout': 'prep'});
    const field = appendTo('textarea');
    field.focus();
    expect(press('F1', {isComposing: true}, field).defaultPrevented).toBe(true);
    expect(press('F1', {repeat: true}, field).defaultPrevented).toBe(true);
    expect(press('F1', {}, field).defaultPrevented).toBe(true);
    expect(send.mock.calls).toEqual([
      [{type: 'item.toggle', input: 'key'}],
      [{type: 'item.toggle', input: 'key'}],
    ]);
    expect(clearState.clearLayer).not.toHaveBeenCalled();
  });

  it.each([
    ['F2', 'all'],
    ['F3', 'slide'],
    ['F4', 'media'],
    ['F5', 'prop'],
    ['F6', 'audio'],
    ['F7', 'message'],
  ])('clears with %s the layer %s and swallows the key', (code, target) => {
    expect(press(code).defaultPrevented).toBe(true);
    expect(clearState.clearLayer).toHaveBeenCalledWith(target);
  });

  it('leaves Shift+F5 inert in show, even when reassigned to audio clear', () => {
    appendTo('section', {'data-workspace-layout': 'show'});
    commandBindingStore.set({'clear.audio': [{code: 'F5', mods: ['shift']}]});
    try {
      expect(press('F5', {shiftKey: true}).defaultPrevented).toBe(true);
      expect(clearState.clearLayer).not.toHaveBeenCalled();
    } finally {
      commandBindingStore.set({});
    }
  });

  it('clear in a text field and during an IME composition', () => {
    press('F2', {}, appendTo('input'));
    press('F3', {isComposing: true}, appendTo('textarea'));
    expect(clearState.clearLayer).toHaveBeenCalledTimes(2);
  });

  it.each(['F1', 'F7'])('leaves %s to a field recording a shortcut', code => {
    const send = vi.fn();
    window.llp = mockLlpApi({live: {send}});
    const recorder = appendTo('div', {'data-shortcut-recording': ''});
    const inner = recorder.appendChild(document.createElement('button'));
    const event = press(code, {}, inner);
    expect(send).not.toHaveBeenCalled();
    expect(clearState.clearLayer).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('run once for a held key and swallow the repeats', () => {
    press('F2');
    const repeated = press('F2', {repeat: true});
    expect(clearState.clearLayer).toHaveBeenCalledTimes(1);
    expect(repeated.defaultPrevented).toBe(true);
  });
});

describe('useClearKeys Ctrl Z', () => {
  let stop: () => void = () => undefined;
  beforeEach(() => {
    stop = renderHook(() => useClearKeys()).unmount;
  });
  afterEach(() => stop());

  it('does not undo a clear and leaves the key to others', () => {
    const event = press('KeyZ', {ctrlKey: true});
    expect(clearState.undoClear).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('useClearKeys', () => {
  function pressOn(
    target: Element,
    code: string,
    options: KeyboardEventInit = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
      code,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    target.dispatchEvent(event);
    return event;
  }

  it('clears with F2 even when a handler below it consumes the key', () => {
    renderHook(() => useClearKeys());
    const field = appendTo('input');
    field.addEventListener('keydown', event => {
      event.preventDefault();
      event.stopPropagation();
    });
    pressOn(field, 'F2');
    expect(clearState.clearLayer).toHaveBeenCalledWith('all');
  });

  it('stops listening when it unmounts', () => {
    const {unmount} = renderHook(() => useClearKeys());
    unmount();
    pressOn(document.body, 'F2');
    expect(clearState.clearLayer).not.toHaveBeenCalled();
  });
});
