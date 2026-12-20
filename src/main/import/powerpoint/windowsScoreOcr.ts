import {readFile, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {
  OCR_BAND_LIMIT,
  parseScoreOcrReply,
  type ScoreOcrReply,
} from '@core/schema/songs/scoreOcr';
import {
  currentWindows,
  windowsPowerShell,
  runPowerShell,
  type WindowsEnvironment,
} from '../../base/windowsPowerShell';

/** Keeps a line when it mostly consists of Korean syllables. */
export function koreanLyric(text: string): string {
  const letters = Array.from(text.replace(/\s/gu, ''));
  const korean = letters.filter(letter => /[가-힣]/u.test(letter)).length;
  if (korean < 2 || korean / letters.length < 0.6) return '';
  return text
    .replace(/[^가-힣 ]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** A band corresponds to one lyric line; join any OCR fragments on it. */
export function bandLyric(lines: readonly string[]): string {
  return lines.map(koreanLyric).filter(Boolean).join(' ');
}

const OCR_REPLY_BYTES = 16 * 1024 * 1024;

const QUERY = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, [Type]$t) {
  $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'ko'))
$paths = [IO.File]::ReadAllText((Join-Path $folder 'ocr-input.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
$bands = New-Object System.Collections.Generic.List[object]
if ($null -ne $engine) {
  foreach ($path in $paths) {
    $lines = @()
    try {
      $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
      $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
      try {
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        try {
          $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
          $lines = @($result.Lines | ForEach-Object { $_.Text })
        } finally { $bitmap.Dispose() }
      } finally { $stream.Dispose() }
    } catch { $lines = @() }
    $bands.Add($lines)
  }
}
$reply = @{ available = ($null -ne $engine); bands = $bands.ToArray() } | ConvertTo-Json -Depth 5 -Compress
[IO.File]::WriteAllText((Join-Path $folder 'ocr-output.json'), $reply, [Text.UTF8Encoding]::new($false))
`;

/** Runs a single hidden Korean OCR process on all prepared bands. */
export async function readWindowsScoreOcr(
  {folder, paths}: {readonly folder: string; readonly paths: readonly string[]},
  signal: AbortSignal,
  environment: WindowsEnvironment = currentWindows(),
): Promise<ScoreOcrReply> {
  const program = windowsPowerShell(environment);
  if (program === null) return {available: false, bands: []};
  if (paths.length > OCR_BAND_LIMIT) throw new Error('Too many OCR bands');
  signal.throwIfAborted();
  await writeFile(
    join(folder, 'ocr-input.json'),
    JSON.stringify(paths),
    'utf8',
  );
  const encodedFolder = Buffer.from(folder, 'utf8').toString('base64');
  const script = `$folder = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedFolder}'))
${QUERY}`;
  await runPowerShell(program, script, {
    signal,
    timeoutMs: 180_000,
    maxBytes: 64 * 1024,
  });
  signal.throwIfAborted();
  const output = join(folder, 'ocr-output.json');
  if ((await stat(output)).size > OCR_REPLY_BYTES) {
    throw new Error('Score OCR reply exceeds its size limit');
  }
  return parseScoreOcrReply(await readFile(output, 'utf8'), paths.length);
}
