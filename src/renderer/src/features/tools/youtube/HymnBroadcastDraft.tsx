import {useState, type JSX} from 'react';
import {HYMNAL_NAMES, hymnTitle} from '@core/hymns';
import {isItemOfKind, type Service} from '@core/schema/services/service';
import type {Hymn} from '@core/schema/songs/hymn';
import {itemTitle} from '@core/slides';
import {fillTemplate} from '@core/youtube';
import {worshipSnapshot} from '@renderer/features/preferences/pages/worshipSnapshot';
import {TemplateField} from '@renderer/features/preferences/pages/YoutubeTemplateField';
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';

export interface Row {
  readonly title: string;
  readonly hymn: Hymn | undefined;
}

function rowsBySection(service: Service): Map<string, Row[]> {
  const sections = new Map<string, Row[]>();
  let rows: Row[] | undefined;
  for (const item of service.order) {
    if (isItemOfKind(item, 'header')) {
      rows = [];
      sections.set(item.name, rows);
    } else if (isItemOfKind(item, 'song')) {
      rows?.push({
        title: itemTitle(item),
        hymn: item.slides.find(slide => slide.hymn !== undefined)?.hymn,
      });
    }
  }
  return sections;
}

export function preview(text: string, sections: Map<string, Row[]>): string {
  return text.replace(/\{[^{}]+\}/gu, match => {
    const [, section, index, part] =
      /^\{([^{}.]+)\.곡\.(\*|\d+)(?:\.(종류|장 번호|제목))?\}$/u.exec(match) ??
      [];
    if (section === undefined || index === undefined) return match;
    const rows = sections.get(section);
    if (rows === undefined) return match;
    if (index === '*') {
      return rows.map((row, i) => `${i + 1}. ${row.title}`).join('\n\n');
    }
    const row = rows[Number(index) - 1];
    if (row === undefined) return match;
    if (part === undefined) return row.title;
    if (row.hymn === undefined) return match;
    if (part === '종류') return HYMNAL_NAMES[row.hymn.hymnal];
    if (part === '장 번호') return String(row.hymn.number);
    return hymnTitle(row.hymn);
  });
}

/** A local preview for comparing the proposed broadcast values. */
export function HymnBroadcastDraft({
  service,
}: {
  readonly service: Service;
}): JSX.Element {
  const sections = rowsBySection(service);
  const first = sections.keys().next().value ?? '';
  const [value, setValue] = useState(`{${first}.곡.1}`);
  const variables = [...sections.keys()].flatMap(name => [
    `{${name}.곡.*}`,
    `{${name}.곡.1}`,
    `{${name}.곡.1.종류}`,
    `{${name}.곡.1.장 번호}`,
    `{${name}.곡.1.제목}`,
  ]);
  return (
    <PropertyGroup title="방송 정보">
      <TemplateField
        label="방송 설명"
        value={value}
        preview={
          import.meta.env.VITE_HYMN_DRAFT === 'today'
            ? fillTemplate(value, worshipSnapshot(service, new Date()))
            : preview(value, sections)
        }
        onChange={setValue}
        limit={5000}
        disabled={false}
        variables={variables}
        multiline
      />
    </PropertyGroup>
  );
}
