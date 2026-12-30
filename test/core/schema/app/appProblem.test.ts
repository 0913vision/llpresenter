import {describe, expect, it} from 'vitest';
import {
  APP_PROBLEM_LIMITS,
  backupFailedProblem,
  fileSkippedProblem,
  macroDroppedProblem,
  parseAppProblem,
  parseAppProblems,
  saveFailedProblem,
} from '@core/schema/app/appProblem';
import {macroIdSchema} from '@core/schema/common/ids';
import {testId} from '@fixtures/core/schema/testHelpers';

const MACRO_ID = 'c63a2e74-9a31-4c4d-8e5f-607182930415';

describe('app problem payloads', () => {
  it('reads a dropped 매크로 and strips unknown fields', () => {
    expect(
      parseAppProblem({
        kind: 'macro-dropped',
        macroId: MACRO_ID,
        name: '예배 시작',
        extra: true,
      }),
    ).toEqual({
      ok: true,
      value: {kind: 'macro-dropped', macroId: MACRO_ID, name: '예배 시작'},
    });
  });

  it.each([
    {kind: 'protection-write', target: 'record', failed: true},
    {kind: 'protection-write', target: 'copies', failed: false},
    {kind: 'backup-recovered'},
    {kind: 'save-failed', name: 'songs.llsong', count: 1},
    {kind: 'save-failed', name: 'x', count: 1000},
    {kind: 'save-recovered'},
    {kind: 'backup-failed', name: '백업'},
    {kind: 'control-reloaded'},
    {kind: 'launch-failed', tasks: ['outputs', 'pictures']},
    {kind: 'graphics-recovered'},
  ])('reads %j', value => {
    expect(parseAppProblem(value)).toEqual({ok: true, value});
  });

  it.each([
    saveFailedProblem('song.llsong', 2, 'disk-full'),
    fileSkippedProblem(1, 'C:/private/song.llsong', 'invalid-content'),
    backupFailedProblem('C:/private/Backups', 'permission'),
  ])('preserves a bounded cause in %j and rejects raw details', problem => {
    expect(parseAppProblem(problem)).toEqual({ok: true, value: problem});
    expect(
      parseAppProblem({...problem, reasonKind: 'C:/private/log.txt'}).ok,
    ).toBe(false);
    expect(parseAppProblem({...problem, reasonKind: undefined}).ok).toBe(false);
  });

  it.each([
    {kind: 'protection-write', target: 'other', failed: true},
    {kind: 'protection-write', target: 'copies', failed: 'true'},
    {kind: 'protection-write', target: 'record'},
    {kind: 'save-failed', name: '', count: 1},
    {kind: 'save-failed', name: 'x', count: 0},
    {kind: 'save-failed', name: 'x', count: 1.5},
    {kind: 'save-failed', name: 'x', count: Number.MAX_SAFE_INTEGER + 1},
    {kind: 'save-failed', count: 1},
  ])('rejects the save problem %j', value => {
    expect(parseAppProblem(value).ok).toBe(false);
  });

  it('builds a save problem that cuts a long name', () => {
    const problem = saveFailedProblem(
      'y'.repeat(APP_PROBLEM_LIMITS.nameCharacters + 5),
      2,
    );
    expect(problem).toEqual({
      kind: 'save-failed',
      name: 'y'.repeat(APP_PROBLEM_LIMITS.nameCharacters),
      count: 2,
    });
    expect(parseAppProblem(problem).ok).toBe(true);
  });

  it('accepts a name at the limit', () => {
    const name = 'x'.repeat(APP_PROBLEM_LIMITS.nameCharacters);
    expect(
      parseAppProblem({kind: 'macro-dropped', macroId: MACRO_ID, name}).ok,
    ).toBe(true);
  });

  it.each([
    null,
    [],
    'macro-dropped',
    {kind: 'disk-full', macroId: MACRO_ID, name: 'x'},
    {kind: 'file-skipped'},
    {kind: 'file-skipped', fileId: 1, name: ''},
    {kind: 'file-skipped', name: 'themes.json'},
    {kind: 'file-skipped', fileId: 0, name: 'themes.json'},
    {kind: 'file-skipped', fileId: 1.5, name: 'themes.json'},
    {
      kind: 'file-skipped',
      fileId: APP_PROBLEM_LIMITS.listed + 1,
      name: 'themes.json',
    },
    {
      kind: 'file-skipped',
      fileId: 1,
      name: 'x'.repeat(APP_PROBLEM_LIMITS.nameCharacters + 1),
    },
    {kind: 'macro-dropped', macroId: 'not-a-uuid', name: 'x'},
    {kind: 'macro-dropped', macroId: MACRO_ID},
    {kind: 'macro-dropped', macroId: MACRO_ID, name: 7},
    {
      kind: 'macro-dropped',
      macroId: MACRO_ID,
      name: 'x'.repeat(APP_PROBLEM_LIMITS.nameCharacters + 1),
    },
  ])('rejects %j', value => {
    expect(parseAppProblem(value).ok).toBe(false);
  });

  it('reads a bounded list of problems', () => {
    const problem = {kind: 'macro-dropped', macroId: MACRO_ID, name: 'x'};
    expect(parseAppProblems([])).toEqual({ok: true, value: []});
    expect(parseAppProblems([problem, problem])).toEqual({
      ok: true,
      value: [problem, problem],
    });
    expect(
      parseAppProblems(
        Array.from({length: APP_PROBLEM_LIMITS.listed}, () => problem),
      ).ok,
    ).toBe(true);
    for (const value of [
      null,
      problem,
      [problem, {kind: 'unknown'}],
      Array.from({length: APP_PROBLEM_LIMITS.listed + 1}, () => problem),
    ]) {
      expect(parseAppProblems(value).ok).toBe(false);
    }
  });

  it('builds a dropped 매크로 problem that cuts a long name at a whole character', () => {
    const macroId = testId(macroIdSchema, MACRO_ID);
    const short = macroDroppedProblem(macroId, '광고');
    expect(short).toEqual({kind: 'macro-dropped', macroId, name: '광고'});
    const pairs = '😀'.repeat(APP_PROBLEM_LIMITS.nameCharacters);
    const long = macroDroppedProblem(macroId, `x${pairs}`);
    expect(long.name).toHaveLength(APP_PROBLEM_LIMITS.nameCharacters - 1);
    expect(long.name.startsWith('x😀')).toBe(true);
    expect(parseAppProblem(long)).toEqual({ok: true, value: long});
  });
});

describe('fileSkippedProblem', () => {
  it.each([
    ['D:\\예배 데이터\\Songs\\a1.llsong', 'a1.llsong'],
    ['/data/settings/screens.json', 'screens.json'],
    ['themes.json', 'themes.json'],
  ])('names %s by its file name %s', (file, name) => {
    const problem = fileSkippedProblem(3, file);
    expect(problem).toEqual({kind: 'file-skipped', fileId: 3, name});
    expect(parseAppProblem(problem).ok).toBe(true);
  });

  it('cuts a long file name at a whole character within the limit', () => {
    const name = `${'가'.repeat(APP_PROBLEM_LIMITS.nameCharacters)}.json`;
    const problem = fileSkippedProblem(1, `C:\\data\\${name}`);
    expect(problem.name).toBe('가'.repeat(APP_PROBLEM_LIMITS.nameCharacters));
    expect(parseAppProblem(problem).ok).toBe(true);
  });

  it('reads a file problem and strips unknown fields', () => {
    expect(
      parseAppProblem({
        kind: 'file-skipped',
        fileId: 2,
        name: 'themes.json',
        file: 'x',
      }),
    ).toEqual({
      ok: true,
      value: {kind: 'file-skipped', fileId: 2, name: 'themes.json'},
    });
  });
});

describe('backup failed problem', () => {
  it('names the backup folder without its path', () => {
    expect(backupFailedProblem('E:/예배/백업/')).toEqual({
      kind: 'backup-failed',
      name: '백업',
    });
  });

  it('cuts a long name at a whole character and refuses an empty one', () => {
    const long = '가'.repeat(APP_PROBLEM_LIMITS.nameCharacters + 5);
    expect(backupFailedProblem(long).name).toHaveLength(
      APP_PROBLEM_LIMITS.nameCharacters,
    );
    expect(parseAppProblem({kind: 'backup-failed', name: ''}).ok).toBe(false);
  });
});

it('accepts only a bounded nonempty list of known missing macro targets', () => {
  const problem = {
    kind: 'macro-missing-target',
    macroId: MACRO_ID,
    name: '찬양',
    targets: ['prop', 'timer'],
  };
  expect(parseAppProblem(problem)).toEqual({ok: true, value: problem});
  for (const targets of [
    [],
    ['unknown'],
    Array.from({length: 9}, () => 'prop'),
  ]) {
    expect(parseAppProblem({...problem, targets}).ok).toBe(false);
  }
});

it('checks the recoverable document kind and id of a skipped file', () => {
  const problem = fileSkippedProblem(1, 'broken.llservice', 'invalid-content');
  const id = '00000000-0000-4000-8000-000000000001';
  expect(
    parseAppProblem({...problem, backup: {kind: 'score', id}}),
  ).toMatchObject({ok: true, value: {backup: {kind: 'score', id}}});
  expect(
    parseAppProblem({...problem, backup: {kind: 'service', id: '../other'}}).ok,
  ).toBe(false);
  expect(parseAppProblem({...problem, backup: {kind: 'template', id}}).ok).toBe(
    false,
  );
});
it('bounds the playlist loss summary', () => {
  const problem = {
    kind: 'playlist-files-missing',
    revision: 2,
    playlists: [{name: 'List', first: 'Track', count: 1}],
    total: 1,
  };
  expect(parseAppProblem(problem).ok).toBe(true);
  expect(parseAppProblem({...problem, playlists: []}).ok).toBe(false);
  expect(parseAppProblem({...problem, total: 0}).ok).toBe(false);
  expect(
    parseAppProblem({
      ...problem,
      playlists: [{...problem.playlists[0], count: 0}],
    }).ok,
  ).toBe(false);
});
