import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {expect, it, onTestFinished, vi} from 'vitest';
import type {LlpApi} from '@contracts/ipc/api';
import {settingsDeleteHistory} from '@renderer/platform/undo/settingsDeleteHistory';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';

it.each(['messages', 'timers', 'props', 'macros'] as const)(
  'replays %s deletions in 진행 through settings only',
  async area => {
    const edit = vi.fn<LlpApi['settings']['edit']>().mockResolvedValue({
      ok: true,
      value: {id: area, revision: 3},
    });
    const send = vi.fn<LlpApi['live']['send']>();
    const api = mockLlpApi({settings: {edit}, live: {send}});
    const history = settingsDeleteHistory(api, area);
    undoTimeline.showTab('show');
    onTestFinished(() => {
      undoTimeline.forget(history);
      undoTimeline.showTab('prep');
    });
    const report = vi.fn();
    history.record(2);

    expect(await undoTimeline.replay('undo', report)).toBe(true);
    expect(await undoTimeline.replay('redo', report)).toBe(true);
    expect(edit.mock.calls).toEqual(
      ['settings.undoDelete', 'settings.redoDelete'].map(type => [
        {type, area, name: 'delete-history', expectedRevision: 2},
      ]),
    );
    expect(send).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  },
);
