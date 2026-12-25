import {execFile} from 'node:child_process';
import {win32} from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);
const LOOKUP = String.raw`
$ErrorActionPreference = 'Stop'
$listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $env:LLP_SCORE_PORT -State Listen -ErrorAction SilentlyContinue
if (!$listener) { return }
$server = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
if ($server -and $server.Path -eq $env:LLP_SCORE_EXE) {
  Write-Output "$($server.Id):$($server.StartTime.Ticks)"
}
`;
const STOP = String.raw`
$ErrorActionPreference = 'Stop'
$server = Get-Process -Id $env:LLP_SCORE_PID -ErrorAction SilentlyContinue
if (!$server) { return }
$null = $server.Handle
if ($server.Path -eq $env:LLP_SCORE_EXE -and $server.StartTime.Ticks -eq [long]$env:LLP_SCORE_STARTED) {
  $server.Kill()
  $server.WaitForExit()
}
`;

/** Only take ownership of the configured executable listening on our port. */
export async function findLeftover(exe: string, port: number) {
  const root = process.env['SystemRoot'];
  if (process.platform !== 'win32' || !root || !win32.isAbsolute(root)) return;
  const shell = win32.join(
    root,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const env = {
    ...process.env,
    LLP_SCORE_EXE: win32.resolve(exe),
    LLP_SCORE_PORT: String(port),
  };
  const query = (script: string) =>
    run(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 5000,
      env,
    });
  const {stdout} = await query(LOOKUP);
  const match = /^(\d+):(\d+)$/.exec(stdout.trim());
  if (!match) return;
  const [, pid, started] = match;
  return async () => {
    await run(shell, ['-NoProfile', '-NonInteractive', '-Command', STOP], {
      windowsHide: true,
      timeout: 5000,
      env: {...env, LLP_SCORE_PID: pid, LLP_SCORE_STARTED: started},
    });
  };
}
