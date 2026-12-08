import {
  fillTemplate,
  TEMPLATE_ITEM_KINDS,
  templateVariables,
  type WorshipSnapshot,
} from '@core/youtube';

interface HelpSection {
  readonly id: string;
  readonly title: string;
  readonly rules: readonly string[];
  readonly examples: readonly string[];
}

function exampleScopes(
  snapshot: WorshipSnapshot | undefined,
  offered: ReadonlySet<string>,
) {
  const sections = snapshot?.sections;
  for (const [name, items] of sections?.byName ?? []) {
    const label = items.find(item => item.label !== undefined)?.label;
    if (label !== undefined && offered.has(`{${name}.1}`)) {
      return {section: name, kind: `${name}.${label}`};
    }
  }
  const label = sections?.all.find(item => item.label !== undefined)?.label;
  return {
    section: sections?.all.length ? '*' : '구역',
    kind: label === undefined ? '구역.종류' : `*.${label}`,
  };
}

/** A section and kind with two or more items, so .번호 and .빈줄 show in the example. */
function listExample(
  snapshot: WorshipSnapshot | undefined,
  offered: ReadonlySet<string>,
  fallback: string,
): string {
  for (const [name, items] of snapshot?.sections?.byName ?? []) {
    if (!offered.has(`{${name}.1}`)) continue;
    const counts = new Map<string, number>();
    for (const {label} of items) {
      if (label === undefined) continue;
      const count = (counts.get(label) ?? 0) + 1;
      if (count >= 2) return `${name}.${label}`;
      counts.set(label, count);
    }
  }
  return fallback;
}

function hymnExample(
  snapshot: WorshipSnapshot | undefined,
  offered: ReadonlySet<string>,
): string {
  if (snapshot?.sections === undefined) return '구역.번호';
  const {all, byName} = snapshot.sections;
  let fallback: string | undefined;
  for (const [name, rows] of [...byName, ['*', all] as const]) {
    if (name !== '*' && !offered.has(`{${name}.1}`)) continue;
    for (const [index, row] of rows.entries()) {
      if (row.label === undefined) continue;
      const selector = `${name}.${String(index + 1)}`;
      fallback ??= selector;
      const token = `{${selector}.장}`;
      const number = fillTemplate(token, snapshot);
      if (number !== '' && number !== token) return selector;
    }
  }
  return fallback ?? '구역.번호';
}

export function youtubeTemplateHelpSections(
  snapshot?: WorshipSnapshot,
): readonly HelpSection[] {
  const offered = new Set(templateVariables(snapshot?.sections));
  const {section, kind} = exampleScopes(snapshot, offered);
  const hymn = hymnExample(snapshot, offered);
  const list = listExample(snapshot, offered, kind);
  return [
    {
      id: 'variables',
      title: '변수',
      rules: [
        '방송 문구를 만들 때 중괄호 안의 이름을 해당 값으로 바꿉니다.',
        '알 수 없는 이름이나 채울 값이 없는 변수는 입력한 그대로 표시합니다.',
      ],
      examples: ['{예배}', '{없는 변수}'],
    },
    {
      id: 'date-and-service',
      title: '날짜와 예배',
      rules: [
        '{년}, {월}, {일}은 문구를 채우는 시점의 현지 날짜를 앞에 0 없이 표시합니다.',
        '단위와 구분 기호는 직접 씁니다.',
        '{예배}는 열린 예배의 이름을, {설교 제목}은 첫 설교의 제목을 표시합니다.',
        '제목 상자의 텍스트가 저장된 항목 이름보다 우선하며 줄바꿈은 공백으로 바꿉니다.',
        '{본문}은 책 이름과 장 번호를 반복하지 않고 본문 범위를 쉼표로 연결합니다.',
        '{방송 링크}는 방송 링크에 표시된 주소를 넣으며 방송을 만들기 전에는 빈 값으로 채웁니다.',
      ],
      examples: [
        '{년}.{월}.{일} ({월}월 {일}일)',
        '{예배}\n{설교 제목}\n{본문}\n{방송 링크}',
      ],
    },
    {
      id: 'service-order',
      title: '예배 순서에서 가져오기',
      rules: [
        '{구역.번호}의 구역에는 예배 순서에 표시된 구역 이름을 씁니다.',
        '앞뒤 공백을 뺀 이름이 정확히 일치하는 첫 구역을 사용합니다.',
        '구역은 다음 구역 직전까지 이어집니다.',
        '번호는 타이틀과 빈 슬라이드를 포함해 1부터 셉니다.',
        '번호 자리에 마지막을 쓰면 마지막 항목을, *를 쓰면 제목을 한 줄에 하나씩 표시합니다.',
        '{*.1}처럼 구역 자리에 *를 쓰면 첫 구역 위의 항목까지 포함한 전체 예배 순서를 사용합니다.',
        '구역이 없거나 결과가 비어 있거나 번호가 범위를 벗어나면 입력한 그대로 표시합니다.',
      ],
      examples: [`{${section}.1}\n{${section}.마지막}`, `{${section}.*}`],
    },
    {
      id: 'item-kinds',
      title: '종류로 고르기',
      rules: [
        '{구역.종류.번호}는 그 종류의 항목만 세어 제목 하나를 표시합니다.',
        '{구역.종류.*}는 해당 항목의 제목을 한 줄에 하나씩 표시합니다.',
        `종류는 ${TEMPLATE_ITEM_KINDS.join(', ')}입니다.`,
        '첫 슬라이드의 테마 용도로 타이틀, 대기 화면, 예배 준비를 구분합니다.',
        '테마를 찾을 수 없고 제목 상자 값이 있으면 타이틀로 보며, 그 밖의 빈 항목은 빈 슬라이드로 봅니다.',
        '점이 든 구역 이름과 구역에 종류를 붙인 이름이 겹치면 종류 지정이 우선합니다.',
        '해당 종류나 번호에 맞는 항목이 없으면 입력한 그대로 표시합니다.',
      ],
      examples: [`{${kind}.1}`, `{${kind}.*}`],
    },
    {
      id: 'list-format',
      title: '목록 모양',
      rules: [
        '목록 변수의 * 뒤에 .번호나 .빈줄을 붙입니다.',
        '.번호는 항목 앞에 1.부터 순서대로 번호를 붙입니다.',
        '.빈줄은 항목 사이에 빈 줄을 하나 넣습니다.',
        '두 옵션은 어느 순서로든 한 번씩 붙일 수 있습니다.',
        '한 항목을 가리키는 변수에 붙이거나 옵션을 반복하면 입력한 그대로 표시합니다.',
      ],
      examples: [`{${list}.*}`, `{${list}.*.번호}`, `{${list}.*.번호.빈줄}`],
    },
    {
      id: 'hymns',
      title: '찬송가',
      rules: [
        '찬송가는 제목 뒤에 찬송가 이름과 장 번호를 붙여 제목 (새찬송가 N장)처럼 표시합니다.',
        '저장된 찬송가 정보를 우선하며, 정보가 없으면 제목 앞의 유효한 장 표기를 읽습니다.',
        '제목 앞에 해당 장 표기가 있으면 표시할 때 뺍니다.',
        '한 항목을 가리키는 변수에 .장이나 .제목을 붙이면 장 번호나 제목을 따로 표시합니다.',
        '일반 곡과 다른 항목은 예배 순서 행의 제목을 그대로 사용하며, .장은 빈 값으로 채웁니다.',
      ],
      examples: [`{${hymn}}`, `{${hymn}.장}장 {${hymn}.제목}`],
    },
  ];
}
