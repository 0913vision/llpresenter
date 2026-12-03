import type {LlpApi} from '@contracts/ipc/api';
import type {PowerPointSource} from '@core/schema/songs/powerpointImport';
import type {TextImportDraft} from '@core/schema/songs/textImport';
import {importedSongTitle} from '@core/slides';
import {powerpointBrightBackgrounds, powerpointSlides} from '@core/songs';
import {openInLibrary} from '@renderer/session/prepTarget';
import {noticeTime, type Notice} from '@renderer/ui/popups/notices';
import {
  openImportedSong,
  requestLeaveSong,
  type ImportPictures,
} from '../draft';
import {powerPointFailureCard} from './powerPointFailure';
import {
  exportPowerPointBackgrounds,
  storePowerPointBackgrounds,
  type PowerPointBackgrounds,
} from './powerPointBackgrounds';

const READING = 'powerpoint:read';
const FAILED = 'PowerPoint 파일을 가져오지 못했습니다.';

interface Reports {
  readonly report: (notice: Notice) => void;
  readonly dismiss: (key: string) => void;
}

/** What the card says when backgrounds are missing, and why when PowerPoint failed. */
function missingBackgrounds(
  failure: PowerPointBackgrounds['failure'],
): readonly [title: string, meta: string] {
  if (failure === undefined) {
    return ['배경을 모두 가져오지 못했습니다.', 'PowerPoint'];
  }
  const {title, meta} = powerPointFailureCard(failure, 'backgrounds');
  return [title, meta];
}

function warn({report}: Reports, title: string, meta?: string): void {
  report({
    key: READING,
    kind: 'warning',
    icon: 'warning',
    title,
    time: noticeTime(),
    ...(meta === undefined ? {} : {meta: [meta]}),
  });
}

/** The title the slides show, or the name of the file. */
function titleOf({fileName, slides}: PowerPointSource): string {
  const slide = powerpointSlides(slides).find(entry => entry.titleSlide);
  const name =
    slide === undefined
      ? ''
      : importedSongTitle({...slide, lines: [...slide.lines]});
  return name === '' ? fileName.replace(/\.[^.]+$/u, '') : name;
}

/** The song the slides become, each on the background found for it. */
function songDraft(
  source: PowerPointSource,
  found: PowerPointBackgrounds['found'],
): TextImportDraft {
  const bright = powerpointBrightBackgrounds(source.slides);
  const slides = powerpointSlides(source.slides).map((slide, index) => {
    const key = source.slides[index]?.background ?? '';
    const picture = found.get(key)?.preview;
    return {
      ...slide,
      lines: [...slide.lines],
      ...(picture === undefined ? {} : {picture}),
      ...(bright.has(key) ? {light: true as const} : {}),
    };
  });
  return {title: titleOf(source), preserveSlides: true, slides};
}

/** The backgrounds of an open import: media files are made of the saved ones. */
class ImportedBackgrounds implements ImportPictures {
  constructor(
    private readonly api: LlpApi,
    private readonly backgrounds: PowerPointBackgrounds,
  ) {}

  readonly keep: ImportPictures['keep'] = (ids, title) =>
    storePowerPointBackgrounds(
      this.api,
      [...this.backgrounds.found.values()].filter(({preview}) =>
        ids.has(preview),
      ),
      title,
    );

  readonly release = (): void => {
    this.backgrounds.release();
  };
}

/** Says the file is read until its backgrounds are there, with 취소. */
function reportReading(
  api: LlpApi,
  {report}: Reports,
  {fileName, cancel}: {readonly fileName: string; readonly cancel: () => void},
): void {
  report({
    key: READING,
    kind: 'info',
    icon: 'fileppt',
    title: 'PowerPoint 파일을 읽고 있습니다.',
    meta: [fileName],
    time: noticeTime(),
    persistent: true,
    actions: [
      {
        icon: 'close',
        label: '취소',
        onSelect: () => {
          cancel();
          api.powerpoint.cancelRead().catch(() => undefined);
        },
      },
    ],
  });
}

/** Frees the file that was read. */
function closeRead(api: LlpApi): void {
  api.powerpoint
    .cancelRead()
    .catch((error: unknown) =>
      console.error('PowerPoint source release failed', error),
    );
}

/**
 * Exports the backgrounds first and then opens the song with them in place,
 * so nothing comes in after the editor shows it.
 */
async function open(
  api: LlpApi,
  source: PowerPointSource,
  reports: Reports,
): Promise<void> {
  const reading = {cancelled: false};
  reportReading(api, reports, {
    fileName: source.fileName,
    cancel: () => {
      reading.cancelled = true;
      api.powerpoint.cancelImages().catch(() => undefined);
    },
  });
  let backgrounds: PowerPointBackgrounds = {
    found: new Map(),
    release: () => undefined,
  };
  try {
    backgrounds = await exportPowerPointBackgrounds(api, source.slides, {
      active: () => !reading.cancelled,
      onFound: () => undefined,
    });
  } catch (error) {
    console.error('Could not export the PowerPoint backgrounds', error);
  } finally {
    closeRead(api);
  }
  if (reading.cancelled) {
    backgrounds.release();
    return;
  }
  reports.dismiss(READING);
  const draft = songDraft(source, backgrounds.found);
  openImportedSong(draft, new ImportedBackgrounds(api, backgrounds));
  openInLibrary();
  const keys = new Set(source.slides.map(({background}) => background));
  if ([...keys].some(key => !backgrounds.found.has(key))) {
    warn(reports, ...missingBackgrounds(backgrounds.failure));
  }
}

/**
 * Asks for a presentation and opens the song it is in the editor, with its
 * backgrounds, without a dialog.
 */
export async function importPowerPointSong(
  api: LlpApi,
  reports: Reports,
): Promise<void> {
  const stop = api.powerpoint.subscribeReading(({fileName}) =>
    reportReading(api, reports, {fileName, cancel: () => undefined}),
  );
  let result: Awaited<ReturnType<typeof api.powerpoint.read>> | undefined;
  try {
    result = await api.powerpoint.read();
  } catch (error) {
    console.error('Could not read the PowerPoint file', error);
  } finally {
    stop();
  }
  reports.dismiss(READING);
  if (result?.ok !== true) {
    warn(reports, FAILED, result?.message);
    return;
  }
  const source = result.value;
  if (source === null) return;
  requestLeaveSong(
    () => {
      open(api, source, reports).catch((error: unknown) =>
        console.error('Could not open the PowerPoint song', error),
      );
    },
    () => {
      api.powerpoint.cancelRead().catch(() => undefined);
    },
  );
}
