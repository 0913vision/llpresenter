import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  undoReason,
  undoTimeline,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';

function owner(name: string, log: string[], works = true): UndoOwner {
  return {
    replay: kind => {
      log.push(`${name}:${kind}`);
      return Promise.resolve(works);
    },
  };
}

const report = vi.fn();
const owners: UndoOwner[] = [];
function made(name: string, log: string[], works = true): UndoOwner {
  const made = owner(name, log, works);
  owners.push(made);
  return made;
}

afterEach(() => {
  for (const each of owners.splice(0)) undoTimeline.forget(each);
  undoTimeline.showTab('prep');
  report.mockReset();
});

describe('undo timeline', () => {
  it('does not undo an older step when a pending deletion fails', async () => {
    const log: string[] = [];
    undoTimeline.record(made('older', log));
    const save = Promise.withResolvers<boolean>();
    undoTimeline.trackDelete(save.promise);
    const undo = undoTimeline.replay('undo', report);
    save.resolve(false);
    expect(await undo).toBe(false);
    expect(log).toEqual([]);
    expect(undoTimeline.get().undo).toBe(1);
  });

  it('runs back the latest step of whichever history made it', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const media = made('media', log);
    undoTimeline.record(service);
    undoTimeline.record(media);
    undoTimeline.record(service);
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('undo', report);
    expect(log).toEqual(['service:undo', 'media:undo', 'service:undo']);
    expect(undoReason('undo')).toBe('되돌릴 편집이 없습니다.');
  });

  it('drops the latest step of a history that ran it back on its own', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const deletes = made('deletes', log);
    undoTimeline.record(deletes);
    undoTimeline.record(service);
    undoTimeline.drop(deletes);
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('undo', report);
    expect(log).toEqual(['service:undo']);
  });

  it('redoes in the opposite order and a new step drops what could be redone', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const labels = made('labels', log);
    undoTimeline.record(service);
    undoTimeline.record(labels);
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('redo', report);
    expect(log.at(-1)).toBe('service:redo');
    undoTimeline.record(labels);
    expect(undoReason('redo')).toBe('다시 실행할 편집이 없습니다.');
    expect(undoTimeline.get().undo).toBe(2);
  });

  it('drops a step its history could not run, and forgets a closed history', async () => {
    const log: string[] = [];
    const broken = made('broken', log, false);
    const service = made('service', log);
    undoTimeline.record(service);
    undoTimeline.record(broken);
    expect(await undoTimeline.replay('undo', report)).toBe(false);
    expect(undoTimeline.get()).toEqual({undo: 1, redo: 0, busy: false});
    undoTimeline.forget(service);
    expect(undoReason('undo')).toBe('되돌릴 편집이 없습니다.');
  });

  it('runs one step at a time, and a press made while one runs runs next instead of being dropped', async () => {
    const finishes: Array<(done: boolean) => void> = [];
    const slow: UndoOwner = {
      replay: () =>
        new Promise<boolean>(resolve => {
          finishes.push(resolve);
        }),
    };
    owners.push(slow);
    undoTimeline.record(slow);
    undoTimeline.record(slow);
    const first = undoTimeline.replay('undo', report);
    const second = undoTimeline.replay('undo', report);
    await vi.waitFor(() => expect(finishes).toHaveLength(1));
    expect(undoTimeline.get().busy).toBe(true);
    finishes[0]?.(true);
    await vi.waitFor(() => expect(finishes).toHaveLength(2));
    finishes[1]?.(true);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(undoTimeline.get()).toEqual({undo: 0, redo: 2, busy: false});
  });

  it('replays list edits in 진행 while preserving other owners and tabs', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const media: UndoOwner = {...made('media', log), effect: 'show-list'};
    owners.push(media);
    undoTimeline.record(service);
    undoTimeline.showTab('show');
    undoTimeline.record(media);
    const other = made('other', log);
    undoTimeline.record(other);
    expect(undoTimeline.get()).toEqual({undo: 1, redo: 0, busy: false});
    expect(undoReason('undo')).toBeUndefined();
    expect(await undoTimeline.replay('undo', report)).toBe(true);
    expect(undoReason('undo')).toBe('되돌릴 편집이 없습니다.');
    expect(await undoTimeline.replay('undo', report)).toBe(false);
    expect(undoReason('redo')).toBeUndefined();
    expect(await undoTimeline.replay('redo', report)).toBe(true);
    expect(await undoTimeline.replay('redo', report)).toBe(false);
    undoTimeline.showTab('prep');
    expect(await undoTimeline.replay('undo', report)).toBe(true);
    expect(log).toEqual(['media:undo', 'media:redo', 'service:undo']);
  });
});

describe('one history per tab', () => {
  it('runs back only the steps made in the tab on screen, and counts only those', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const song = made('song', log);
    undoTimeline.showTab('prep');
    undoTimeline.record(service);
    undoTimeline.showTab('library');
    undoTimeline.record(song);
    undoTimeline.record(song);
    expect(undoTimeline.get().undo).toBe(2);

    await undoTimeline.replay('undo', report);
    undoTimeline.showTab('prep');
    expect(undoTimeline.get()).toMatchObject({undo: 1, redo: 0});
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('undo', report);

    expect(log).toEqual(['song:undo', 'service:undo']);
    undoTimeline.showTab('library');
    expect(undoTimeline.get()).toMatchObject({undo: 1, redo: 1});
  });

  it('puts back the steps of a history that came back, last in its tab, and keeps what can be redone', async () => {
    const log: string[] = [];
    const song = made('song', log);
    const deletes = made('deletes', log);
    undoTimeline.showTab('library');
    undoTimeline.record(song);
    undoTimeline.record(deletes);
    undoTimeline.forget(song);
    await undoTimeline.replay('undo', report);
    undoTimeline.resume(song, 2, 'library');
    expect(undoTimeline.get()).toMatchObject({undo: 2, redo: 1});
    await undoTimeline.replay('undo', report);
    await undoTimeline.replay('redo', report);
    await undoTimeline.replay('redo', report);
    expect(log).toEqual([
      'deletes:undo',
      'song:undo',
      'song:redo',
      'deletes:redo',
    ]);
  });

  it('drops the steps a history made in another tab once it makes one here', async () => {
    const log: string[] = [];
    const renames = made('renames', log);
    undoTimeline.showTab('library');
    undoTimeline.record(renames);
    undoTimeline.showTab('prep');
    undoTimeline.record(renames);

    undoTimeline.showTab('library');
    expect(undoTimeline.get().undo).toBe(0);
    undoTimeline.showTab('prep');
    await undoTimeline.replay('undo', report);
    expect(log).toEqual(['renames:undo']);
  });

  it('lets a new step drop what its own tab could redo and keep the other tabs', async () => {
    const log: string[] = [];
    const service = made('service', log);
    const song = made('song', log);
    undoTimeline.showTab('prep');
    undoTimeline.record(service);
    await undoTimeline.replay('undo', report);
    undoTimeline.showTab('library');
    undoTimeline.record(song);
    await undoTimeline.replay('undo', report);
    undoTimeline.record(song);

    expect(undoTimeline.get().redo).toBe(0);
    undoTimeline.showTab('prep');
    expect(undoTimeline.get().redo).toBe(1);
  });
});
