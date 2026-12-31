import {readdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {Saver} from '@main/store/files/saver';
import {parseLabels} from '@core/schema/services/labels';
import {makeTempDir} from '@fixtures/tempDir';
import {resolveLocations} from '@main/store/locations/locations';
import {
  readSettingsFile,
  settingsLocation,
  type SettingsLocation,
} from '@main/store/settings/settingsFile';
import {writeJson} from '@fixtures/main/store/testFiles';

const BROKEN_JSON = '{"labels": ';
const OLDER_COPY = '2026-10-24T09-00-00.000Z.json';
const NEWER_COPY = '2026-10-25T09-00-00.000Z.json';

function labelsFile(name: string, key: string | null = null) {
  return {
    format: 'llsettings.labels',
    schemaVersion: 1,
    labels: [{name, color: '#5FB8C2', key}],
  };
}

async function tempLocation(): Promise<SettingsLocation> {
  const folder = await makeTempDir();
  return {
    file: join(folder, 'Settings', 'labels.json'),
    copies: join(folder, '.recovery', 'settings', 'labels'),
  };
}

async function namesIn(location: SettingsLocation) {
  const {data} = await readSettingsFile(location, parseLabels);
  return data?.labels.map(({name}) => name) ?? null;
}

describe('saving settings after startup', () => {
  const copyName = 'labels.broken-20261025-091203.json';

  async function prepare(original: string) {
    const location = await tempLocation();
    const {file} = location;
    await writeJson(file, labelsFile('Initial'));
    await writeFile(file, original);
    const reportCopyProblem = vi.fn();
    const saver = new Saver({
      copies: {keepPrevious: async () => ({ok: true, value: undefined})},
      reportCopyProblem,
    });
    await readSettingsFile(location, parseLabels, saver);
    const save = (name: string) =>
      saver.save({
        target: {file, kind: 'settings', id: 'labels'},
        text: JSON.stringify(labelsFile(name)),
      });
    const folder = dirname(file);
    return {
      file,
      folder,
      copy: join(folder, copyName),
      save,
      reportCopyProblem,
    };
  }

  it.each([
    BROKEN_JSON,
    JSON.stringify({...labelsFile('Old'), format: 'llsettings.props'}),
    JSON.stringify({...labelsFile('Old'), labels: 'invalid'}),
  ])('keeps the exact broken bytes once for %s', async original => {
    const {file, folder, copy, save} = await prepare(original);
    expect(await readdir(folder)).toEqual(['labels.json']);
    vi.useFakeTimers({toFake: ['Date']});
    try {
      vi.setSystemTime(new Date(2026, 9, 25, 9, 12, 3));
      expect(await save('First')).toMatchObject({ok: true});
      expect(await readFile(copy)).toEqual(Buffer.from(original));
      vi.setSystemTime(new Date(2026, 9, 25, 9, 12, 4));
      expect(await save('Second')).toMatchObject({ok: true});
      expect(await readdir(folder)).toEqual([copyName, 'labels.json']);
      expect(await readFile(file, 'utf8')).toBe(
        JSON.stringify(labelsFile('Second')),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks a write when the copy name is occupied and retries safely', async () => {
    const {file, copy, save, reportCopyProblem} = await prepare(BROKEN_JSON);
    await writeFile(copy, 'previous');
    vi.useFakeTimers({toFake: ['Date']});
    try {
      vi.setSystemTime(new Date(2026, 9, 25, 9, 12, 3));
      const result = await save('First');
      if (result.ok) throw new Error('Expected the copy to fail');
      expect(result.error.file).toBe(file);
      expect(result.error.message).toContain('EEXIST');
      expect(result.error.message).toContain(copy);
      expect(reportCopyProblem).toHaveBeenCalledWith(
        expect.objectContaining({file}),
      );
      expect(await readFile(file, 'utf8')).toBe(BROKEN_JSON);
      expect(await readFile(copy, 'utf8')).toBe('previous');
      vi.setSystemTime(new Date(2026, 9, 25, 9, 12, 4));
      expect(await save('Retry')).toMatchObject({ok: true});
      expect(await readFile(copy.replace('1203', '1204'), 'utf8')).toBe(
        BROKEN_JSON,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves a healthy file without a broken copy', async () => {
    const {folder, save} = await prepare(JSON.stringify(labelsFile('Old')));
    expect(await save('New')).toMatchObject({ok: true});
    expect(await readdir(folder)).toEqual(['labels.json']);
  });
});

describe('settingsLocation', () => {
  it('puts the file in 설정 and its copies under settings in .recovery', () => {
    const {locations} = resolveLocations(
      {},
      {documents: join('C:', 'Docs'), developmentFolder: null},
    );

    expect(settingsLocation(locations, 'labels')).toEqual({
      file: join(locations.settings, 'labels.json'),
      copies: join(locations.recovery, 'settings', 'labels'),
    });
  });
});

describe('readSettingsFile', () => {
  it('runs from the file when it passes the schema', async () => {
    const location = await tempLocation();
    await writeJson(location.file, labelsFile('1절'));
    await writeJson(join(location.copies, NEWER_COPY), labelsFile('후렴'));

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data?.labels.map(({name}) => name)).toEqual(['1절']);
    expect(read.problems).toEqual([]);
  });

  it('runs with the defaults, without a problem, when there is no file', async () => {
    const location = await tempLocation();

    expect(await readSettingsFile(location, parseLabels)).toEqual({
      data: null,
      problems: [],
    });
  });

  it('reports the parts of the file that were dropped', async () => {
    const location = await tempLocation();
    await writeJson(location.file, labelsFile('후렴', 'C'));

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data?.labels).toEqual([
      {name: '후렴', color: '#5FB8C2', key: 'C'},
    ]);
    expect(read.problems).toEqual([]);
  });

  it('runs a broken file from its newest copy and keeps the file as it was', async () => {
    const location = await tempLocation();
    await writeJson(location.file, BROKEN_JSON);
    await writeJson(join(location.copies, OLDER_COPY), labelsFile('1절'));
    await writeJson(join(location.copies, NEWER_COPY), labelsFile('후렴'));

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data?.labels.map(({name}) => name)).toEqual(['후렴']);
    expect(read.problems).toMatchObject([{kind: 'json', file: location.file}]);
    expect(read.problems[0]?.message).toContain(
      `running from the recovery copy ${join(location.copies, NEWER_COPY)}`,
    );
    expect(await readFile(location.file, 'utf8')).toBe(BROKEN_JSON);
  });

  it('uses a recovery copy when a JSON string contains invalid UTF-8', async () => {
    const location = await tempLocation();
    await writeJson(location.file, labelsFile('placeholder'));
    await writeJson(join(location.copies, NEWER_COPY), labelsFile('Invented'));
    const parts = JSON.stringify(labelsFile('MARKER')).split('MARKER');
    const before = parts[0];
    const after = parts[1];
    if (before === undefined || after === undefined) {
      throw new Error('Missing fixture marker');
    }
    const bytes = Buffer.concat([
      Buffer.from(before),
      Buffer.from([0xff]),
      Buffer.from(after),
    ]);
    await writeFile(location.file, bytes);
    const read = await readSettingsFile(location, parseLabels);
    expect(read.data?.labels.map(({name}) => name)).toEqual(['Invented']);
    expect(read.problems).toMatchObject([{kind: 'read', file: location.file}]);
    expect(await readFile(location.file)).toEqual(bytes);
  });

  it('reports the parts of the chosen copy that were dropped, with its path', async () => {
    const location = await tempLocation();
    const copy = join(location.copies, NEWER_COPY);
    await writeJson(location.file, BROKEN_JSON);
    await writeJson(copy, labelsFile('후렴', 'C'));

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data?.labels).toEqual([
      {name: '후렴', color: '#5FB8C2', key: 'C'},
    ]);
    expect(read.problems).toMatchObject([{kind: 'json', file: location.file}]);
  });

  it('passes over a copy that is broken too', async () => {
    const location = await tempLocation();
    await writeJson(location.file, BROKEN_JSON);
    await writeJson(join(location.copies, OLDER_COPY), labelsFile('1절'));
    await writeJson(join(location.copies, NEWER_COPY), BROKEN_JSON);
    await writeJson(join(location.copies, 'notes.txt'), labelsFile('후렴'));

    expect(await namesIn(location)).toEqual(['1절']);
  });

  it('runs with the defaults when no copy is readable, and says so', async () => {
    const location = await tempLocation();
    await writeJson(location.file, {...labelsFile('1절'), labels: 'none'});
    await writeJson(join(location.copies, NEWER_COPY), BROKEN_JSON);

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data).toBeNull();
    expect(read.problems).toMatchObject([{kind: 'invalid', field: 'labels'}]);
    expect(read.problems[0]?.message).toContain('running with the defaults');
  });

  it('reports a copies folder it cannot read and runs with the defaults', async () => {
    const location = await tempLocation();
    await writeJson(location.file, BROKEN_JSON);
    await writeJson(location.copies, 'a file where the folder should be');

    const read = await readSettingsFile(location, parseLabels);

    expect(read.data).toBeNull();
    expect(read.problems).toEqual([
      expect.objectContaining({kind: 'json', file: location.file}),
      expect.objectContaining({kind: 'read', file: location.copies}),
    ]);
  });
});
