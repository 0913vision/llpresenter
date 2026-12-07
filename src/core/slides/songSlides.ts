import type {TextImportDraft} from '@core/schema/songs/textImport';
import {singleLineName} from '@core/common/singleLineName';
import type {Hymn} from '@core/schema/songs/hymn';
import type {Slide} from '@core/schema/slides/slide';
import {isTitleText} from '@core/schema/songs/songTitle';
import type {SlideBackground} from '@core/schema/screens/theme';
import {SONG_THEME_IDS} from '@core/theme';
import {hymnAt, hymnTitle, isTitleOf} from '@core/hymns';
import {withText, withTheme} from './edits';
import {makeSlide, type SlideMaking} from './make';

type ImportedSlide = TextImportDraft['slides'][number];

/** What the title slide of a song says. */
interface SongTitle {
  readonly hymn: Hymn | null;
  readonly title: string;
  readonly subtitle: string;
}

/** Reads a title slide; a hymn is known by its number. */
function titleOf({lines, titleLineCount: count = 1}: ImportedSlide): SongTitle {
  const rows = lines.map(row => row.trim()).filter(row => row !== '');
  const at = rows.findIndex(row => hymnAt(row) !== null);
  const named = hymnAt(rows[at] ?? '');
  if (named !== null) {
    const [title = '', ...rest] = [named.rest, ...rows.toSpliced(at, 1)].filter(
      row => row !== '',
    );
    if (rest.length === 0) return {hymn: named.hymn, title, subtitle: ''};
  }
  return {
    hymn: null,
    title: lines.slice(0, count).join('\n'),
    subtitle: lines.slice(count).join('\n'),
  };
}

/** The name of the song that a title slide is of. */
export function importedSongTitle(slide: ImportedSlide): string {
  const {hymn, title} = titleOf(slide);
  const name = singleLineName(title);
  if (hymn === null) return name;
  return name || hymnTitle(hymn);
}

/** The texts of a title slide, and the theme for them. */
export function titleContent(
  source: ImportedSlide,
): Pick<Slide, 'texts' | 'theme' | 'hymn'> {
  const {hymn, title, subtitle} = titleOf(source);
  const themes =
    source.light === true ? SONG_THEME_IDS.light : SONG_THEME_IDS.dark;
  if (hymn === null) {
    return {theme: themes.title, texts: textOf({제목: title, 부제: subtitle})};
  }
  // NOTE(0913vision): The theme writes the hymn and its title in the hymnal, so
  // only a title with other words is a text of the slide.
  return {
    theme: themes.hymnTitle,
    hymn,
    texts: textOf({제목: isTitleOf(hymn, title) ? '' : title}),
  };
}

/** The slides of a song that was imported, its title slide first. */
export function songSlides(
  making: SlideMaking,
  draft: Pick<TextImportDraft, 'background' | 'slides'>,
): readonly Slide[] {
  return draft.slides.map(source => {
    const label = source.label?.trim();
    const media = source.picture ?? draft.background;
    const background: {background?: SlideBackground} =
      media === undefined ? {} : {background: {kind: 'media', media}};
    const common = {
      ...background,
      ...(label === undefined || label === '' ? {} : {label}),
    };
    if (source.titleSlide === true) {
      const {theme, ...content} = titleContent(source);
      return makeSlide(making, 'songTitle', {
        ...common,
        ...content,
        // NOTE(0913vision): An ordinary title has the theme the operator uses.
        ...(theme === SONG_THEME_IDS.dark.title ? {} : {theme}),
      });
    }
    return makeSlide(making, 'lyrics', {
      ...common,
      texts: textOf({가사: source.lines.join('\n')}),
      ...(source.light === true ? {theme: SONG_THEME_IDS.light.lyrics} : {}),
    });
  });
}

/** Leaves out the boxes without text. */
function textOf(texts: Readonly<Record<string, string>>) {
  return Object.fromEntries(
    Object.entries(texts).filter(([, text]) => text !== ''),
  );
}

/** The slides with the new name of their song on the slide that shows it. */
export function withSongTitle(
  slides: readonly Slide[],
  from: string,
  to: string,
): readonly Slide[] {
  const shown = slides.findIndex(
    slide => slide.texts['제목']?.trim() === from.trim(),
  );
  if (shown >= 0) {
    return slides.map((slide, index) =>
      index === shown ? {...slide, texts: {...slide.texts, 제목: to}} : slide,
    );
  }
  // NOTE(0913vision): A song can show its title as the only 가사 of its first
  // slide (PowerPoint songs); that slide is its title too and follows it.
  const [first, ...rest] = slides;
  return first !== undefined &&
    first.texts['제목'] === undefined &&
    isTitleText(first.texts['가사'] ?? '', from)
    ? [{...first, texts: {...first.texts, 가사: to}}, ...rest]
    : slides;
}

/** The slides a new song starts with. */
export function newSongSlides(
  making: SlideMaking,
  title: string,
  hymn?: Hymn,
): readonly Slide[] {
  return [
    makeSlide(making, 'songTitle', {
      texts: {제목: title},
      ...(hymn === undefined
        ? {}
        : {theme: SONG_THEME_IDS.dark.hymnTitle, hymn}),
    }),
    makeSlide(making, 'lyrics'),
  ];
}

/** Sets the title slide's hymn while keeping its own title and custom theme. */
export function withTitleHymn(slide: Slide, hymn: Hymn | undefined): Slide {
  const {hymn: previous, ...rest} = slide;
  if (hymn?.hymnal === previous?.hymnal && hymn?.number === previous?.number) {
    return slide;
  }
  const themes = Object.values(SONG_THEME_IDS).find(
    ({title, hymnTitle, lyrics}) =>
      slide.theme === title ||
      slide.theme === hymnTitle ||
      slide.theme === lyrics,
  );
  const theme =
    themes === undefined ? slide.theme : hymn ? themes.hymnTitle : themes.title;
  const typedHymn = hymnAt(slide.texts['찬송가'] ?? '');
  const outdatedNumber =
    previous !== undefined &&
    typedHymn?.hymn.hymnal === previous.hymnal &&
    typedHymn.hymn.number === previous.number &&
    (typedHymn.rest === '' || isTitleOf(previous, typedHymn.rest));
  const updated = hymn === undefined ? rest : {...rest, hymn};
  const themed = withTheme(
    outdatedNumber ? withText(updated, '찬송가', '') : updated,
    theme,
  );
  const title = slide.texts['제목'] ?? '';
  const legacyTitle = slide.texts['가사'];
  if (hymn !== undefined && title === '' && legacyTitle?.trim()) {
    return withText(withText(themed, '가사', ''), '제목', legacyTitle);
  }
  if (hymn === undefined && title.trim() === '' && previous !== undefined) {
    return withText(themed, '제목', hymnTitle(previous));
  }
  if (
    hymn !== undefined &&
    previous !== undefined &&
    title === hymnTitle(previous)
  ) {
    return withText(themed, '제목', hymnTitle(hymn));
  }
  return themed;
}
