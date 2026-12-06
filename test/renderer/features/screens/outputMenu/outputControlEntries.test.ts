import {afterEach, expect, it} from 'vitest';
import {outputMenuFixture as fixture} from '@fixtures/renderer/platform/outputMenu';
import {MAIN_ID, CAPTIONS_ID, STAGE_ID} from '@fixtures/core/screenDocuments';
import {
  outputGroup,
  standbyEntry,
} from '@renderer/features/screens/outputMenu/outputControlEntries';

afterEach(() => {
  delete window.llp;
});

it('toggles whole output groups and broadcast through bounded transactions', () => {
  const {input, send} = fixture();
  const audience = input.screens.filter(screen => screen.kind !== 'stage');
  const stage = input.screens.filter(screen => screen.kind === 'stage');
  for (const screens of [audience, stage, audience.slice(1)]) {
    outputGroup(screens, input.outputs).onSelect?.();
  }
  expect(send.mock.calls).toEqual([
    [
      {
        type: 'live.batch',
        commands: [MAIN_ID, CAPTIONS_ID].map(screenId => ({
          type: 'output.set',
          screenId,
          on: false,
        })),
      },
    ],
    [
      {
        type: 'live.batch',
        commands: [{type: 'output.set', screenId: STAGE_ID, on: true}],
      },
    ],
    [
      {
        type: 'live.batch',
        commands: [{type: 'output.set', screenId: CAPTIONS_ID, on: true}],
      },
    ],
  ]);
  const source = input.screens[0];
  if (!source) throw new Error('Missing screen');
  send.mockClear();
  const many = Array.from({length: 257}, (_, index) => ({
    ...source,
    id: `screen-${index}`,
  }));
  outputGroup(many, {}).onSelect?.();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenNthCalledWith(2, {
    type: 'live.batch',
    commands: [{type: 'output.set', screenId: 'screen-256', on: true}],
  });
});

it('offers the standby shortcut command when the toggle can act', () => {
  const {send} = fixture();
  const standby = standbyEntry(true);
  expect(standby).toMatchObject({label: '대기 화면', command: 'item.stop'});
  expect(standby.disabled).not.toBe(true);
  standby.onSelect?.();
  expect(send).toHaveBeenCalledExactlyOnceWith({type: 'item.toggle'});
  expect(standbyEntry(false).disabled).toBe(true);
});
