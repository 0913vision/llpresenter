import {hymnAt} from '@core/hymns';
import {hymnLabel, withoutHymnLabel} from '@core/schema/songs/hymn';
import {
  isPaletteLabel,
  SONG_LABEL,
  type SectionItem,
  type WorshipSections,
} from './worshipSections';

/** A single scripture passage in reading order. */
export interface Passage {
  book: string;
  chapter: string | number;
  verseStart: string | number;
  verseEnd: string | number;
  endChapter?: number;
}

/** Values available when filling a template, including the current local date. */
export interface WorshipSnapshot {
  /** Today's local date at fill time, formatted as YYYY.MM.DD; not a service field. */
  today: string;
  broadcastLink?: string;
  worship?: string;
  sermonTitle?: string;
  passages?: readonly Passage[];
  sections?: WorshipSections;
}

/** Variables available in every broadcast template. */
export const TEMPLATE_VARIABLES = [
  '{년}',
  '{월}',
  '{일}',
  '{방송 링크}',
  '{예배}',
  '{설교 제목}',
  '{본문}',
] as const;

const SONG_PROPERTIES = ['장', '제목'] as const;

/** Offers section and kind variables, including hymn properties for songs. */
export function templateVariables(
  sections: WorshipSnapshot['sections'],
): readonly string[] {
  const named = Array.from(sections?.byName ?? []).filter(
    ([name, items]) => items.length > 0 && name !== '*' && !/[{}]/u.test(name),
  );
  const scopes: ReadonlyArray<readonly [string, readonly SectionItem[]]> =
    sections !== undefined && sections.all.length > 0 && named.length === 0
      ? [['*', sections.all]]
      : named;
  return [
    ...TEMPLATE_VARIABLES,
    ...scopes.flatMap(([name, items]) => {
      const labels = new Set(items.map(item => item.label));
      labels.delete(undefined);
      return [
        ...(sectionKind(name, sections) === undefined
          ? sectionExamples(name)
          : []),
        ...Array.from(labels).flatMap(label => {
          const scope = `${name}.${label}`;
          return [
            ...sectionExamples(scope),
            ...(label === SONG_LABEL
              ? SONG_PROPERTIES.map(property => `{${scope}.1.${property}}`)
              : []),
          ];
        }),
      ];
    }),
  ];
}

function sectionExamples(scope: string): string[] {
  return [`{${scope}.1}`, `{${scope}.*}`, `{${scope}.마지막}`];
}

/** Joins consecutive passages while omitting repeated books and chapters. */
export function formatPassages(passages: readonly Passage[]): string {
  return passages
    .map((passage, index) => {
      const start = String(passage.verseStart).trim();
      const end = String(passage.verseEnd).trim();
      const chapter = String(passage.chapter).trim();
      const range =
        passage.endChapter !== undefined &&
        String(passage.endChapter) !== chapter
          ? `${start}~${passage.endChapter}:${end}`
          : !end || start === end
            ? start
            : `${start}~${end}`;
      const address = range ? `${chapter}:${range}` : `${chapter}장`;
      const previous = passages[index - 1];
      if (previous?.book === passage.book) {
        return start &&
          String(previous.endChapter ?? previous.chapter).trim() === chapter
          ? range
          : address;
      }
      return `${passage.book} ${address}`;
    })
    .join(', ');
}

/** Replaces populated variables and leaves missing values visible. */
export function fillTemplate(
  template: string,
  snapshot: WorshipSnapshot,
): string {
  const [, year, month, day] =
    /^(\d{4})\.(0[1-9]|1[0-2])\.(0[1-9]|[12]\d|3[01])$/.exec(snapshot.today) ??
    [];
  const values: Record<string, string | undefined> = {
    년: year === undefined ? undefined : String(Number(year)),
    월: month === undefined ? undefined : String(Number(month)),
    일: day === undefined ? undefined : String(Number(day)),
    예배: snapshot.worship,
    '설교 제목': snapshot.sermonTitle,
    본문: snapshot.passages?.length
      ? formatPassages(snapshot.passages)
      : undefined,
  };
  return template.replace(/\{([^{}]+)\}/g, (match, key: string) => {
    if (key === '방송 링크') return snapshot.broadcastLink ?? '';
    const value = values[key];
    return typeof value === 'string' && value.trim()
      ? value
      : (fillSectionVariable(key, snapshot.sections) ?? match);
  });
}

function fillSectionVariable(
  key: string,
  sections: WorshipSnapshot['sections'],
): string | undefined {
  const [, scope, firstFormat, secondFormat, selector, property] =
    /^(.+)\.(?:\*(?:\.(번호|빈줄)(?:\.(번호|빈줄))?)?|(마지막|\d+)(?:\.(장|제목))?)$/su.exec(
      key,
    ) ?? [];
  if (scope === undefined) return undefined;
  const kind = sectionKind(scope, sections);
  const items =
    kind === undefined
      ? sectionRows(scope, sections)
      : kind.rows.filter(item => item.label === kind.label);
  if (!items?.length) return undefined;
  if (selector === undefined) {
    if (secondFormat !== undefined && firstFormat === secondFormat) {
      return undefined;
    }
    const formats = [firstFormat, secondFormat];
    const numbered = formats.includes('번호');
    return items
      .map((item, index) => {
        const value = sectionItemValue(item);
        return numbered ? `${index + 1}. ${value}` : value;
      })
      .join(formats.includes('빈줄') ? '\n\n' : '\n');
  }
  const item =
    selector === '마지막' ? items.at(-1) : items[Number(selector) - 1];
  if (item === undefined) return undefined;
  if (property === undefined) return sectionItemValue(item);
  if (item.label === undefined) return undefined;
  const {title, hymn} = sectionItemHeading(item);
  if (property === '장') {
    return hymn === undefined ? '' : String(hymn.number);
  }
  return title;
}

function sectionItemValue(item: SectionItem): string {
  const {title, hymn} = sectionItemHeading(item);
  return hymn === undefined ? title : `${title} (${hymnLabel(hymn)})`;
}

function sectionItemHeading(
  item: SectionItem,
): Pick<SectionItem, 'title' | 'hymn'> {
  if (item.hymn !== undefined) {
    return {title: withoutHymnLabel(item.title, item.hymn), hymn: item.hymn};
  }
  const named = item.label === SONG_LABEL ? hymnAt(item.title) : null;
  return named === null ? item : {title: named.rest, hymn: named.hymn};
}

function sectionRows(
  scope: string,
  sections: WorshipSnapshot['sections'],
): readonly SectionItem[] | undefined {
  const name = scope.trim();
  return name === '*' ? sections?.all : sections?.byName.get(name);
}

interface SectionKind {
  readonly rows: readonly SectionItem[];
  readonly label: string;
}

function sectionKind(
  scope: string,
  sections: WorshipSnapshot['sections'],
): SectionKind | undefined {
  const [, name, label] = /^(.+)\.([^.]+)$/su.exec(scope) ?? [];
  if (name === undefined || label === undefined || !isPaletteLabel(label)) {
    return undefined;
  }
  const rows = sectionRows(name, sections);
  return rows === undefined ? undefined : {rows, label};
}

/** Uses the broadcast link alone when the operator has left the message blank. */
export function fillShareTemplate(
  template: string,
  snapshot: WorshipSnapshot,
): string {
  return fillTemplate(template.trim() ? template : '{방송 링크}', snapshot);
}
