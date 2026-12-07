import {EventEmitter} from 'node:events';
import {afterEach, expect, it, vi} from 'vitest';
import {remoteEndpoints} from '@contracts/ipc/remote';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {RemoteBridge} from '@main/remote/bridge';

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);
vi.mock('electron', () => ({ipcMain: ipc.ipcMain}));

afterEach(() => ipc.reset());

function setup() {
  let destroyed = false;
  const contents = Object.assign(new EventEmitter(), {
    id: 1,
    isDestroyed: () => destroyed,
    send: vi.fn(),
  });
  const readContents = vi.fn(() => (destroyed ? null : contents));
  const bridge = new RemoteBridge(
    {
      get webContents() {
        return readContents();
      },
    },
    recordingLogger(),
  );
  ipc.send(remoteEndpoints.ready, undefined, contents);
  return {
    bridge,
    contents,
    readContents,
    destroy: () => {
      destroyed = true;
    },
  };
}

it('removes listeners from the original live contents after replacement', async () => {
  const {bridge, contents, readContents} = setup();
  const pending = bridge.ask({kind: 'service'});
  expect(contents.send).toHaveBeenCalledOnce();
  readContents.mockReturnValue(
    Object.assign(new EventEmitter(), {
      id: 2,
      isDestroyed: () => false,
      send: vi.fn(),
    }),
  );
  readContents.mockClear();
  bridge.dispose();
  expect(readContents).not.toHaveBeenCalled();
  expect(contents.listenerCount('did-start-loading')).toBe(0);
  expect(contents.listenerCount('render-process-gone')).toBe(0);
  expect(ipc.open()).toBe(0);
  await expect(pending).resolves.toBeNull();
});

it('settles calls and closes IPC after the control window is destroyed', async () => {
  const {bridge, contents, destroy, readContents} = setup();
  const pending = bridge.ask({kind: 'service'});
  expect(contents.send).toHaveBeenCalledOnce();
  const remove = vi.spyOn(contents, 'removeListener');
  destroy();
  readContents.mockClear();
  expect(() => bridge.dispose()).not.toThrow();
  expect(readContents).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(ipc.open()).toBe(0);
  await expect(pending).resolves.toBeNull();
  await expect(bridge.ask({kind: 'service'})).resolves.toBeNull();
});
