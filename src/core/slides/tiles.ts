import {BIBLE_BOOKS, displayPassageReference, verseLabel} from '@core/bible';
import {singleLineName} from '@core/common/singleLineName';
import {hymnAt, hymnLabel, hymnTitle} from '@core/hymns';
import {NO_LABEL_COLOR, type LabelColor} from '@core/labels';
import type {Hymn} from '@core/schema/songs/hymn';
import type {ShowTile} from '@core/schema/services/showService';
import {
  hasSlides,
  type ServiceItem,
  type SlidesItem,
} from '@core/schema/services/service';
import type {Slide} from '@core/schema/slides/slide';
import {
  type SlideContent,
  AUTO_TOKENS,
  type AutoValues,
} from '@core/schema/slides/slideContent';
import {songSlidesOf, type Song} from '@core/schema/songs/song';
import {verseKey} from './passageSlides';

/** What an item says about its slides beside the slides themselves. */
export interface SlideSource {
  readonly kind: SlidesItem['kind'];
  readonly title: string;
  /** The address of the passage the item is made of. */
  readonly passage?: string | undefined;
}

interface SongName {
  /** The song's name without its hymn number. */
  readonly title: string;
  readonly hymn: Hymn | undefined;
}

/**
 * A song's name and the hymn it is, from its name (새찬송가 91장 슬픈 마음)
 * or from its title slide; a name that is only the number takes the title of
 * the hymnal.
 */
function songName(name: string, shown: Hymn | undefined): SongName {
  const first = name.split(/\r?\n/u, 1)[0] ?? '';
  const named = hymnAt(first);
  const hymn = named?.hymn ?? shown;
  const own = (
    named === null ? name : named.rest + name.slice(first.length)
  ).trim();
  return {title: own || (hymn === undefined ? '' : hymnTitle(hymn)), hymn};
}

function hymnValues(hymn: Hymn | undefined): AutoValues {
  return hymn === undefined
    ? {}
    : {
        [AUTO_TOKENS.hymnNumber]: hymnLabel(hymn),
        [AUTO_TOKENS.hymnTitle]: hymnTitle(hymn),
      };
}

/** The values a theme can use on each slide of a list. */
export function autoValues(
  slides: readonly Slide[],
  source: SlideSource,
): readonly AutoValues[] {
  const counts = new Map<string, number>();
  const song =
    source.kind === 'song'
      ? songName(source.title, slides.find(slide => slide.hymn)?.hymn)
      : undefined;
  return slides.map((slide, index) => {
    const number = (counts.get(slide.theme) ?? 0) + 1;
    counts.set(slide.theme, number);
    const {label, hymn} = slide;
    const repeated = label !== undefined && slides[index - 1]?.label === label;
    return {
      [AUTO_TOKENS.number]: String(number),
      [AUTO_TOKENS.item]: source.title,
      ...(label === undefined ? {} : {[AUTO_TOKENS.label]: label}),
      ...(label === undefined || repeated
        ? {}
        : {[AUTO_TOKENS.newLabel]: label}),
      ...(source.passage === undefined
        ? {}
        : {[AUTO_TOKENS.passage]: source.passage}),
      ...(song === undefined ? {} : {[AUTO_TOKENS.song]: song.title}),
      ...hymnValues(hymn ?? song?.hymn),
    };
  });
}

/** What a tile is called under its picture. */
function captions(
  slides: readonly Slide[],
  kind: SlidesItem['kind'],
): ReadonlyArray<string | null> {
  const parts = new Map<string, number>();
  for (const {verse} of slides) {
    if (verse === undefined) continue;
    const key = verseKey(verse);
    parts.set(key, (parts.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return slides.map(slide => {
    const {verse, label} = slide;
    if (verse !== undefined) {
      const key = verseKey(verse);
      const part = (seen.get(key) ?? 0) + 1;
      seen.set(key, part);
      if (label === undefined) {
        const book = BIBLE_BOOKS.find(entry => entry.id === verse.book);
        const name = `${book?.koreanShort ?? ''}${verse.chapter}:${verseLabel(verse)}`;
        return (parts.get(key) ?? 0) > 1 ? `${name} (${part})` : name;
      }
    }
    if (label !== undefined) return singleLineName(label);
    if (kind === 'song') return null;
    const text = Object.values(slide.texts).find(value => value.trim() !== '');
    return text === undefined ? null : singleLineName(text);
  });
}

/** The slides of a list as tiles, with everything that is worked out for them. */
export function slideTiles(
  slides: readonly Slide[],
  source: SlideSource,
  colors: ReadonlyMap<string, LabelColor> = new Map(),
): readonly ShowTile[] {
  const autos = autoValues(slides, source);
  const names = captions(slides, source.kind);
  return slides.map((slide, index) => ({
    slide,
    auto: autos[index] ?? {},
    caption: names[index] ?? null,
    labelColor:
      slide.label === undefined
        ? NO_LABEL_COLOR
        : (colors.get(slide.label) ?? NO_LABEL_COLOR),
  }));
}

/** The texts of a tile, as its theme draws them. */
export function tileContent({slide, auto}: ShowTile): SlideContent {
  return {
    texts: slide.texts,
    auto,
    ...(slide.next === undefined ? {} : {next: slide.next}),
    ...(slide.continued === undefined ? {} : {continued: true}),
  };
}

function itemName(item: ServiceItem): string {
  if (!hasSlides(item)) return item.name;
  if (item.kind === 'bible') return itemPassage(item.passage.ref, item.slides);
  if (item.kind !== 'sermon') return item.name;
  const title = item.slides.find(
    slide => (slide.texts['제목'] ?? '').trim() !== '',
  )?.texts['제목'];
  return title ?? item.name;
}

function itemPassage(ref: string, slides: readonly Slide[]): string {
  return displayPassageReference(
    ref,
    slides.find(slide => slide.verse !== undefined)?.verse,
    slides.findLast(slide => slide.verse !== undefined)?.verse,
  );
}

/** The item name for a single-line heading or list. */
export function itemTitle(item: ServiceItem): string {
  return singleLineName(itemName(item));
}

/** What an item says about its slides. */
export function slideSourceOf(item: SlidesItem): SlideSource {
  return {
    kind: item.kind,
    title: itemName(item),
    ...('passage' in item
      ? {passage: itemPassage(item.passage.ref, item.slides)}
      : {}),
  };
}

/** The 장 tiles of an item, in slide order. */
export function itemTiles(
  item: SlidesItem,
  colors?: ReadonlyMap<string, LabelColor>,
): readonly ShowTile[] {
  return slideTiles(item.slides, slideSourceOf(item), colors);
}

/** The 장 tiles of a song of the library, in slide order. */
export function songTiles(
  song: Pick<Song, 'title' | 'titleSlide' | 'slides'>,
  colors?: ReadonlyMap<string, LabelColor>,
): readonly ShowTile[] {
  return slideTiles(
    songSlidesOf(song),
    {kind: 'song', title: song.title},
    colors,
  );
}
