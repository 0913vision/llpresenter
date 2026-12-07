import type {Hymn} from '@core/schema/songs/hymn';
import {hymnOf} from '@core/schema/songs/hymnOf';
import {
  hasSlides,
  isItemOfKind,
  type ServiceItem,
  type ServiceItemOf,
  type SlidesItem,
} from '@core/schema/services/service';
import type {SlidePurpose} from '@core/schema/screens/theme';
import type {Slide} from '@core/schema/slides/slide';

const ITEM_LABELS = {
  song: '곡',
  sermon: '설교',
  bible: '성경 구절',
  notice: '광고',
  media: '미디어',
} as const satisfies Record<
  Exclude<SlidesItem['kind'], 'blank' | 'liturgy'>,
  string
>;

export const SONG_LABEL = ITEM_LABELS.song;

const LITURGY_LABELS = {
  creed: '사도신경',
  prayer: '주기도문',
} as const satisfies Record<ServiceItemOf<'liturgy'>['liturgy'], string>;

const BLANK_LABELS = {
  title: '타이틀',
  blank: '빈 슬라이드',
  standby: '대기 화면',
  preparation: '예배 준비',
} as const;

type BlankPurpose = keyof typeof BLANK_LABELS;
type ItemLabel =
  | (typeof ITEM_LABELS)[keyof typeof ITEM_LABELS]
  | (typeof LITURGY_LABELS)[keyof typeof LITURGY_LABELS]
  | (typeof BLANK_LABELS)[BlankPurpose];

const PALETTE_LABELS: ReadonlySet<string> = new Set([
  ...Object.values(ITEM_LABELS),
  ...Object.values(LITURGY_LABELS),
  ...Object.values(BLANK_LABELS),
]);

/** The item kinds accepted by broadcast template variables. */
export const TEMPLATE_ITEM_KINDS: readonly string[] = [...PALETTE_LABELS];

/** Whether a variable suffix names an item kind in the palette. */
export function isPaletteLabel(label: string): boolean {
  return PALETTE_LABELS.has(label);
}

/** A service row title, with a palette label when the kind is known. */
export interface SectionItem {
  title: string;
  label?: ItemLabel;
  hymn?: Hymn;
}

/** Items in service order, including the rows before the first section. */
export interface WorshipSections {
  all: readonly SectionItem[];
  byName: ReadonlyMap<string, readonly SectionItem[]>;
}

interface SectionDisplay {
  itemTitle(item: ServiceItem): string;
  slidePurpose(slide: Slide): SlidePurpose | undefined;
}

/** Groups rows by the first section with each name, and by the whole service. */
export function worshipSections(
  order: readonly ServiceItem[],
  display: SectionDisplay,
): WorshipSections {
  const all: SectionItem[] = [];
  const byName = new Map<string, SectionItem[]>();
  let items: SectionItem[] | undefined;
  for (const item of order) {
    if (isItemOfKind(item, 'header')) {
      const name = item.name.trim();
      items = undefined;
      if (name && !byName.has(name)) {
        items = [];
        byName.set(name, items);
      }
    } else {
      const row = sectionItem(item, display);
      all.push(row);
      items?.push(row);
    }
  }
  return {all, byName};
}

function sectionItem(item: ServiceItem, display: SectionDisplay): SectionItem {
  const title = display.itemTitle(item);
  if (!hasSlides(item)) return {title};
  const label = itemLabel(item, display);
  const hymn = hymnOf(item);
  return hymn === undefined ? {title, label} : {title, label, hymn};
}

function itemLabel(item: SlidesItem, display: SectionDisplay): ItemLabel {
  switch (item.kind) {
    case 'blank':
      return BLANK_LABELS[blankPurpose(item.slides[0], display)];
    case 'liturgy':
      return LITURGY_LABELS[item.liturgy];
    case 'song':
    case 'sermon':
    case 'bible':
    case 'notice':
    case 'media':
      return ITEM_LABELS[item.kind];
  }
}

function blankPurpose(
  slide: Slide | undefined,
  display: SectionDisplay,
): BlankPurpose {
  if (slide === undefined) return 'blank';
  const purpose = display.slidePurpose(slide);
  if (
    purpose === 'title' ||
    purpose === 'preparation' ||
    purpose === 'standby'
  ) {
    return purpose;
  }
  return purpose === undefined && slide.texts['제목']?.trim()
    ? 'title'
    : 'blank';
}
