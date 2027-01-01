import {BIBLE_BOOKS, displayPassageReference, verseLabel} from '@core/bible';
import {singleLineName} from '@core/common/singleLineName';
import {hymnLabel, hymnTitle} from '@core/hymns';
import {NO_LABEL_COLOR, type LabelColor} from '@core/labels';
import {withoutHymnLabel, type Hymn} from '@core/schema/songs/hymn';
import {hymnOf} from '@core/schema/songs/hymnOf';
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
  /** The library title slide's hymn. Null when the title slide has no hymn. */
  readonly hymn?: Hymn | null;
}

function songName(name: string, hymn: Hymn | undefined): string {
  const title = name.trim();
  if (hymn === undefined) return title;
  return withoutHymnLabel(title, hymn) || hymnTitle(hymn);
}

function hymnValues(hymn: Hymn | undefined): AutoValues {
  return hymn === undefined
    ? {}
    : {
        [AUTO_TOKENS.hymnNumber]: hymnLabel(hymn),
        [AUTO_TOKENS.hymnTitle]: hymnTitle(hymn),
      };
}

/**
 * The addresses a sermon names on the slides that show no verse: its own
 * passage, then the passages added to it, each once and in slide order.
 */
function sermonPassages(slides: readonly Slide[], own: string): string {
  const added = slides.flatMap(({verse, texts}) => {
    const address = texts['주소'];
    return verse === undefined ||
      address === undefined ||
      address.startsWith(own)
      ? []
      : [address];
  });
  return [own, ...new Set(added)].join(', ');
}

/** The values a theme can use on each slide of a list. */
export function autoValues(
  slides: readonly Slide[],
  source: SlideSource,
): readonly AutoValues[] {
  const counts = new Map<string, number>();
  const songHymn =
    source.hymn === undefined && source.kind === 'song'
      ? hymnOf({kind: 'song', name: source.title, slides})
      : (source.hymn ?? undefined);
  const song =
    source.kind === 'song' ? songName(source.title, songHymn) : undefined;
  const named =
    source.kind === 'sermon' && source.passage !== undefined
      ? sermonPassages(slides, source.passage)
      : source.passage;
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
        : {
            [AUTO_TOKENS.passage]:
              slide.verse === undefined
                ? (named ?? source.passage)
                : source.passage,
          }),
      ...(song === undefined ? {} : {[AUTO_TOKENS.song]: song}),
      ...hymnValues(hymn ?? songHymn),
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

/** The full caption and the verse part that must stay visible when space is short. */
export function tileCaption(tile: ShowTile | undefined) {
  const label = tile?.caption ?? undefined;
  const slide = tile?.slide;
  if (slide?.verse === undefined || slide.label !== undefined) return {label};
  const versePart = label?.match(/ \(\d+\)$/u)?.[0];
  return {label, versePart};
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
  song: Pick<Song, 'format' | 'title' | 'titleSlide' | 'slides'>,
  colors?: ReadonlyMap<string, LabelColor>,
): readonly ShowTile[] {
  return slideTiles(
    songSlidesOf(song),
    {kind: 'song', title: song.title, hymn: hymnOf(song) ?? null},
    colors,
  );
}
