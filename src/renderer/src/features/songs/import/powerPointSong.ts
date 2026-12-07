import type {LlpApi} from '@contracts/ipc/api';
import type {PowerPointSource} from '@core/schema/songs/powerpointImport';
import type {TextImportDraft} from '@core/schema/songs/textImport';
import {hymnTitle} from '@core/hymns';
import {importedSongTitle, titleContent} from '@core/slides';
import {powerpointBrightBackgrounds, powerpointSlides} from '@core/songs';
import {openInLibrary} from '@renderer/session/prepTarget';
import {openImportedSong, type ImportPictures} from '../draft';
import {powerPointFailureCard} from './powerPointFailure';
import {
  exportPowerPointBackgrounds,
  storePowerPointBackgrounds,
  type PowerPointBackgrounds,
} from './powerPointBackgrounds';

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

/** The name proposed for a recognized hymn in the temporary design. */
export function draftHymnTitle(
  slide: Parameters<typeof titleContent>[0],
): string | undefined {
  const content = titleContent(slide);
  if (content.hymn === undefined) return undefined;
  return content.texts['제목'] ?? hymnTitle(content.hymn);
}
/** The title the slides show, or the name of the file. */
function titleOf({fileName, slides}: PowerPointSource): string {
  const slide = powerpointSlides(slides).find(entry => entry.titleSlide);
  const name =
    slide === undefined
      ? ''
      : importedSongTitle({...slide, lines: [...slide.lines]});
  if (import.meta.env.VITE_HYMN_DRAFT === '1' && slide !== undefined) {
    const hymnName = draftHymnTitle({...slide, lines: [...slide.lines]});
    if (hymnName !== undefined) return hymnName;
  }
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

/** Prepares backgrounds and opens the imported draft once they are ready. */
export async function openPowerPointSong(
  api: LlpApi,
  source: PowerPointSource,
  job: {
    readonly active: () => boolean;
    readonly progress: (done: number, total: number) => void;
  },
) {
  const keys = new Set(source.slides.map(({background}) => background));
  let backgrounds: PowerPointBackgrounds;
  try {
    backgrounds = await exportPowerPointBackgrounds(api, source.slides, {
      active: job.active,
      onFound: found => job.progress(found.size, keys.size),
    });
  } catch (error) {
    console.error('Could not export the PowerPoint backgrounds', error);
    backgrounds = {found: new Map(), release: () => undefined};
  }
  if (!job.active()) {
    backgrounds.release();
    return null;
  }
  const draft = songDraft(source, backgrounds.found);
  const title = openImportedSong(
    draft,
    new ImportedBackgrounds(api, backgrounds),
  );
  openInLibrary();
  return {
    title,
    warning:
      backgrounds.found.size < keys.size
        ? missingBackgrounds(backgrounds.failure)
        : undefined,
  };
}
