import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {build} from 'vite';
import {expect, it, onTestFinished} from 'vitest';
import {runStepProcess} from '../../../../scripts/verify/step-process.mts';
import {electronTestArgs} from '@fixtures/electronLaunch';
import {makeTempDir} from '@fixtures/tempDir';
import {
  ELECTRON_STARTUP_DEADLINE_MS,
  PIXEL_CHECK_DEADLINE_MS,
  SYNTAX_CHECK_DEADLINE_MS,
  ownPixelFixture,
} from '../../../fixtures/main/windows/pixelFixtureLifecycle.mts';

const PROCESS_DEADLINE_MS =
  ELECTRON_STARTUP_DEADLINE_MS + PIXEL_CHECK_DEADLINE_MS + 10_000;
const TEST_DEADLINE_MS =
  PROCESS_DEADLINE_MS + SYNTAX_CHECK_DEADLINE_MS + 60_000;
const WINDOWS_CI =
  process.platform === 'win32' &&
  process.env['GITHUB_ACTIONS'] === 'true' &&
  process.env['RUNNER_OS'] === 'Windows';

it.skipIf(!WINDOWS_CI)(
  'paints the fitted presenter size before and after a maximized-like resize',
  {timeout: TEST_DEADLINE_MS},
  async () => {
    const root = await makeTempDir();
    const outDir = join(root, 'main');
    await build({
      configFile: false,
      resolve: {
        alias: {
          '@core': resolve('src/core'),
          '@contracts': resolve('src/contracts'),
        },
      },
      logLevel: 'silent',
      ssr: {noExternal: true, external: ['electron']},
      build: {
        ssr: resolve('test/fixtures/main/outputs/presenterPage.mts'),
        outDir,
        rolldownOptions: {
          external: ['electron', /^node:/],
          output: {format: 'cjs', entryFileNames: 'index.cjs'},
        },
      },
    });
    const main = join(outDir, 'index.cjs');
    const userData = join(root, 'user-data');
    await mkdir(userData);
    const binary: unknown = createRequire(import.meta.url)('electron');
    if (typeof binary !== 'string') throw new Error('Expected Electron binary');
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) =>
          !['node_options', 'electron_run_as_node'].includes(key.toLowerCase()),
      ),
    );
    const syntax = await runStepProcess({
      name: 'presenter page fixture syntax',
      file: process.execPath,
      args: ['--check', main],
      env,
      deadlineMs: SYNTAX_CHECK_DEADLINE_MS,
      interrupt: new AbortController().signal,
    });
    expect(syntax.exitCode, syntax.output).toBe(0);
    const fixture = ownPixelFixture(interrupt =>
      runStepProcess({
        name: 'presenter page size',
        file: binary,
        args: electronTestArgs([main, userData]),
        env: {...env, LLP_PRESENTER_PAGE_CI: '1'},
        deadlineMs: PROCESS_DEADLINE_MS,
        interrupt,
      }),
    );
    onTestFinished(() => fixture.stop());
    const result = await fixture.running;
    expect(result.exitCode, result.output).toBe(0);
    expect(result.leftRunning, result.output).toBe(false);
    expect(result.output).toContain('presenter page size passed');
  },
);
