import {renderHook} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import type {RemoteControlRequest} from '@core/schema/remote/control';
import {startRemoteControl} from '@renderer/app/remoteControl';
import {useShowCommandHandlers} from '@renderer/features/presentation/keyboard/showKeys';
import * as showState from '@renderer/session/show/show';
import {useCommandShortcuts} from '@renderer/ui/keys/commandDispatcher';

it('runs show and clear commands in 진행 while 준비 and a text field have focus', () => {
  const main = document.createElement('main');
  main.dataset['workspaceLayout'] = 'prep';
  const field = document.createElement('textarea');
  const show = document.createElement('div');
  show.dataset['workspaceFrame'] = 'show';
  show.setAttribute('inert', '');
  main.append(field, show);
  document.body.append(main);
  field.focus();
  const next = vi
    .spyOn(showState, 'outputNext')
    .mockImplementation(() => undefined);
  const clear = vi.fn();
  const handlers = renderHook(() => {
    useShowCommandHandlers();
    useCommandShortcuts([
      {id: 'clear.slide', when: event => event.target === show, run: clear},
    ]);
  });
  let receive: (request: RemoteControlRequest) => void = () => undefined;
  const reply = vi.fn();
  const stop = startRemoteControl({
    ready: vi.fn(),
    reply,
    subscribe: listener => {
      receive = listener;
      return () => undefined;
    },
  });
  receive({requestId: '1', kind: 'command', id: 'show.next'});
  receive({requestId: '2', kind: 'command', id: 'clear.slide'});
  expect(next).toHaveBeenCalledOnce();
  expect(clear).toHaveBeenCalledOnce();
  expect(reply).toHaveBeenCalledWith({requestId: '1', result: 'ran'});
  expect(reply).toHaveBeenCalledWith({requestId: '2', result: 'ran'});
  expect(document.activeElement).toBe(field);
  stop();
  handlers.unmount();
  main.remove();
  next.mockRestore();
});
