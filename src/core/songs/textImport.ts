import {normalizeSlideText} from '@core/common/slideText';
import type {
  TextImportDraft,
  TextImportSource,
  TextImportOptions,
  TextImportPreviewRequest,
  TextImportPreviewResult,
} from '@core/schema/songs/textImport';
import {fileStem} from '@core/common/fileName';
import {TEXT_IMPORT_LIMITS} from '@core/schema/songs/textImportLimits';
import {importHeaderKey, knownImportLabel} from './importLabelMapping';

type DraftSlide = TextImportDraft['slides'][number];
type Unit = readonly string[] | null;

interface Section {
  readonly label: string | null;
  readonly lines: readonly string[];
  readonly section: number;
}

type LabelMatch =
  | {readonly kind: 'label'; readonly name: string}
  | {readonly kind: 'oversized'}
  | {readonly kind: 'none'};

function parseBracketLabel(line: string): LabelMatch {
  const match = /^\[([^[\]]+)\]$/u.exec(line.trim());
  if (!match) return {kind: 'none'};
  const name = match[1]?.trim();
  if (name === undefined || name === '') return {kind: 'none'};
  if (name.length > TEXT_IMPORT_LIMITS.label) return {kind: 'oversized'};
  return {kind: 'label', name};
}

function plainLabel(
  line: string,
  names: ReadonlySet<string>,
  standalone: boolean,
): LabelMatch {
  const candidate = line.trim().replace(/:$/u, '').trim();
  const wrapped = /^(?:\((.*)\)|<(.*)>|【(.*)】)$/u.exec(candidate);
  const name = (
    wrapped?.[1] ??
    wrapped?.[2] ??
    wrapped?.[3] ??
    candidate
  ).trim();
  if (name.length > TEXT_IMPORT_LIMITS.label) return {kind: 'none'};
  const kind = knownImportLabel(name, names);
  if (kind === undefined || (standalone && kind === 'instrumental')) {
    return {kind: 'none'};
  }
  return {kind: 'label', name};
}

type ImportLine =
  | Exclude<LabelMatch, {kind: 'none'}>
  | {readonly kind: 'lyric' | 'title'; readonly text: string};

function* importLines(
  lines: readonly string[],
  options: Pick<TextImportOptions, 'labels' | 'labelNames'>,
  firstLine: TextImportOptions['firstLine'],
): Generator<ImportLine> {
  let clipboardTitle = firstLine === 'title';
  const names = new Set(options.labelNames?.map(importHeaderKey));
  let atStart = true;
  for (const [index, line] of lines.entries()) {
    let match: LabelMatch = {kind: 'none'};
    if (options.labels !== 'off') {
      match = parseBracketLabel(line);
      if (match.kind === 'none' && atStart && line !== '') {
        match = plainLabel(line, names, !lines[index + 1]);
      }
    }
    if (match.kind !== 'none') {
      yield match;
      atStart = true;
    } else if (clipboardTitle && line !== '') {
      yield {kind: 'title', text: line.trim()};
      clipboardTitle = false;
      atStart = true;
    } else {
      yield {kind: 'lyric', text: line};
      atStart = line === '';
    }
  }
}

function normalizeLines(text: string): string[] | null {
  const normalized = normalizeSlideText(text)
    .replaceAll('\t', ' ')
    .replace(/^(?:[^\S\n]*\n)*/u, '')
    .trimEnd();
  if (normalized === '') return [];
  const lines = normalized
    .split('\n', TEXT_IMPORT_LIMITS.lines + 1)
    .map(line => line.trimEnd());
  if (lines.length > TEXT_IMPORT_LIMITS.lines) return null;
  return lines;
}

/**
 * A header found in imported text, and the first lyric line under its first
 * use.
 */
export interface ImportHeader {
  readonly name: string;
  readonly firstLine: string;
}

/** Lists distinct headers in file order, with the first use's first lyric line. */
export function textImportHeaders(
  input: string | TextImportSource,
  labelNames: readonly string[] = [],
  firstLine?: TextImportOptions['firstLine'],
): readonly ImportHeader[] {
  const headers = new Map<string, ImportHeader>();
  let pending: string | null = null;
  const source =
    typeof input === 'string'
      ? {source: 'clipboard' as const, fileName: null, text: input}
      : input;
  const parsed = prepareImport(source, {
    labels: 'bracketLine',
    labelNames,
    firstLine: firstLine ?? 'lyrics',
  });
  if (parsed === null) return [];
  for (const match of parsed.lines) {
    if (match.kind === 'label' || match.kind === 'oversized') {
      pending = null;
      if (match.kind === 'oversized') continue;
      const key = importHeaderKey(match.name);
      if (headers.has(key)) continue;
      headers.set(key, {name: match.name, firstLine: ''});
      pending = key;
    } else if (
      pending !== null &&
      match.kind === 'lyric' &&
      match.text !== ''
    ) {
      const header = headers.get(pending);
      if (header !== undefined) {
        headers.set(pending, {...header, firstLine: match.text.trim()});
      }
      pending = null;
    }
  }
  return [...headers.values()];
}

function prepareImport(
  source: TextImportSource,
  options: Pick<TextImportOptions, 'labels' | 'labelNames' | 'firstLine'>,
) {
  const lines = normalizeLines(source.text);
  if (lines === null) return null;
  let title = source.source === 'file' ? fileStem(source.fileName) : '';
  if (
    source.source === 'file' &&
    lines[0]?.trim() === title.trim() &&
    !lines[1]
  ) {
    lines.shift();
  }
  const parsed = [
    ...importLines(
      lines,
      options,
      source.source === 'clipboard' ? options.firstLine : 'lyrics',
    ),
  ];
  for (const line of parsed) {
    if (line.kind === 'title') title = line.text;
  }
  return {title, lines: parsed};
}

function* sections(
  lines: readonly ImportLine[],
): Generator<Section | 'oversized'> {
  let label: string | null = null;
  let content: string[] = [];
  let section = 0;
  for (const match of lines) {
    if (match.kind === 'oversized') {
      yield 'oversized';
      return;
    }
    if (match.kind !== 'label') {
      if (match.kind === 'lyric') content.push(match.text);
      continue;
    }
    if (content.some(line => line !== '')) {
      yield {label, lines: content, section: section++};
    }
    content = [];
    label = match.name;
  }
  if (content.some(line => line !== '')) {
    yield {label, lines: content, section};
  }
}

function paragraphUnits(lines: readonly string[]): Unit[] {
  const units: Unit[] = [];
  let paragraph: string[] = [];
  for (const line of lines) {
    if (line !== '') paragraph.push(line);
    else if (paragraph.length > 0) {
      units.push(paragraph);
      paragraph = [];
    }
  }
  if (paragraph.length > 0) units.push(paragraph);
  return units;
}

function splitUnits(
  lines: readonly string[],
  options: TextImportOptions,
): readonly Unit[] | null {
  switch (options.split) {
    case 'blankLine':
      return paragraphUnits(lines);
    case 'lineBreak':
      return lines.map(line => (line === '' ? null : [line]));
    case 'symbol': {
      const chunks = lines
        .join('\n')
        .split(options.symbol ?? '/', TEXT_IMPORT_LIMITS.units + 1);
      if (chunks.length > TEXT_IMPORT_LIMITS.units) return null;
      return chunks
        .map(chunk => chunk.trim())
        .filter(chunk => chunk !== '')
        .map(chunk => chunk.split('\n'));
    }
    default: {
      const unhandled: never = options.split;
      return unhandled;
    }
  }
}

class DraftSlides {
  readonly slides: DraftSlide[] = [];
  overflow = false;
  private lines: string[] = [];
  private units = 0;
  private totalUnits = 0;
  private label: string | null = null;
  private section = 0;
  private totalCharacters: number;

  constructor(
    private readonly options: TextImportOptions,
    initialCharacters: number,
  ) {
    this.totalCharacters = initialCharacters;
  }

  startSection(label: string | null, section: number): void {
    this.flush();
    this.label = label;
    this.section = section;
  }

  append(lines: readonly string[]): void {
    this.totalUnits++;
    if (this.totalUnits > TEXT_IMPORT_LIMITS.units) {
      this.overflow = true;
      return;
    }
    if (this.units > 0 && this.options.split === 'blankLine') {
      this.lines.push('');
    }
    for (const line of lines) this.lines.push(line);
    this.units++;
    if (this.units >= this.options.unitsPerSlide) this.flush();
  }

  flush(): void {
    if (this.lines.length === 0) return;
    if (this.slides.length >= TEXT_IMPORT_LIMITS.slides) {
      this.overflow = true;
      return;
    }
    const slide: DraftSlide =
      this.label === null
        ? {lines: this.lines, section: this.section}
        : {label: this.label, lines: this.lines, section: this.section};
    const slideCharacters =
      JSON.stringify(slide).length + (this.slides.length === 0 ? 0 : 1);
    if (
      this.totalCharacters + slideCharacters >
      TEXT_IMPORT_LIMITS.draftCharacters
    ) {
      this.overflow = true;
      return;
    }
    this.totalCharacters += slideCharacters;
    this.slides.push(slide);
    this.lines = [];
    this.units = 0;
  }
}

function invalidSize(): TextImportPreviewResult {
  return {
    ok: false,
    error: {
      reason: 'invalid',
      message: 'The text import exceeds its size limit',
    },
  };
}

/** Builds an unsaved draft without changing songs, settings, or label lists. */
export function convertTextImport({
  source,
  options,
}: TextImportPreviewRequest): TextImportPreviewResult {
  if (
    source.text.length > TEXT_IMPORT_LIMITS.characters ||
    options.unitsPerSlide > TEXT_IMPORT_LIMITS.unitsPerSlide
  ) {
    return invalidSize();
  }
  if (source.text.includes('\uFFFD')) {
    return {
      ok: false,
      error: {
        reason: 'decode-failed',
        message: 'The text contains replacement characters',
      },
    };
  }
  const parsed = prepareImport(source, options);
  if (parsed === null) return invalidSize();
  const {title} = parsed;
  const draft = new DraftSlides(
    options,
    JSON.stringify({title: title.trim() || '가져온 곡', slides: []}).length,
  );
  for (const section of sections(parsed.lines)) {
    if (section === 'oversized') return invalidSize();
    draft.startSection(section.label, section.section);
    const units = splitUnits(section.lines, options);
    if (units === null) return invalidSize();
    for (const unit of units) {
      if (unit === null) draft.flush();
      else draft.append(unit);
      if (draft.overflow) return invalidSize();
    }
    draft.flush();
    if (draft.overflow) return invalidSize();
  }
  if (draft.slides.length === 0) {
    return {
      ok: false,
      error: {reason: 'empty', message: 'The import has no lyric lines'},
    };
  }
  return {ok: true, value: {title, slides: draft.slides}};
}
