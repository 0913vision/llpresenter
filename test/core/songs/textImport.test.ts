import {describe, expect, it} from 'vitest';
import type {
  TextImportOptions,
  TextImportPreviewRequest,
} from '@core/schema/songs/textImport';
import {convertTextImport, textImportHeaders} from '@core/songs/textImport';
import {TEXT_IMPORT_LIMITS} from '@core/schema/songs/textImportLimits';

const defaults: TextImportOptions = {
  split: 'lineBreak',
  unitsPerSlide: 2,
  labels: 'bracketLine',
  firstLine: 'lyrics',
};

function request(
  text: string,
  options: Partial<TextImportOptions> = {},
): TextImportPreviewRequest {
  return {
    source: {source: 'file', fileName: 'Example.song.txt', text},
    options: {...defaults, ...options},
  };
}

function draft(text: string, options: Partial<TextImportOptions> = {}) {
  const result = convertTextImport(request(text, options));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('text import conversion', () => {
  it('lists distinct headers in file order with the first lyric of their first use', () => {
    expect(
      textImportHeaders(
        '\uFEFFIntro\r\n\r\n[ Chorus ]\r\n\r\n First lyric\r\nSecond lyric\r\n[chorus]\r\nLater\r\n[Tag]\r\n[Bridge]\r\nFinal\r\n[tag]\r\nNot the first use\r\n(not a header)',
      ),
    ).toEqual([
      {name: 'Chorus', firstLine: 'First lyric'},
      {name: 'Tag', firstLine: ''},
      {name: 'Bridge', firstLine: 'Final'},
    ]);
  });
  it.each([
    ['1절', '1절'],
    [' ( 후렴 ) ', '후렴'],
    ['<브릿지>:', '브릿지'],
    ['【Verse 1】', 'Verse 1'],
    [' cHoRus :', 'cHoRus'],
    ['[Unknown]', 'Unknown'],
    ['My Label', 'My Label'],
  ])('recognizes %s in the preview and mapping step', (line, name) => {
    const text = `Example.song\n\n${line}\n\nFirst`;
    const labelNames = ['My Label'];
    expect(draft(text, {labelNames}).slides).toEqual([
      {label: name, lines: ['First'], section: 0},
    ]);
    expect(textImportHeaders(request(text).source, labelNames)).toEqual([
      {name, firstLine: 'First'},
    ]);
  });

  it.each([
    '전주',
    '간주',
    '후주',
    'Intro',
    'Instrumental',
    '엔딩',
    '<Outro>:',
    '후렴구를 부르자',
    '1절 다시',
    'Chrous',
    '(후렴>',
    'Example.song',
  ])('keeps %s as a lyric in a later block', line => {
    expect(draft(`First\n\n${line}`).slides[1]?.lines).toEqual([line]);
  });

  it('keeps a title followed by lyrics and a known name inside a block', () => {
    expect(draft('Example.song\n후렴').slides[0]?.lines).toEqual([
      'Example.song',
      '후렴',
    ]);
    expect(draft('1절\n후렴\nFirst\n\n간주\nLast').slides).toEqual([
      {label: '후렴', lines: ['First'], section: 0},
      {label: '간주', lines: ['Last'], section: 1},
    ]);
    expect(draft('후렴\nFirst', {labels: 'off'}).slides[0]?.lines).toEqual([
      '후렴',
      'First',
    ]);
  });

  it('recognizes clipboard labels before selecting the title', () => {
    expect(
      convertTextImport({
        source: {
          source: 'clipboard',
          fileName: null,
          text: '1절\nTitle\nFirst',
        },
        options: {...defaults, firstLine: 'title'},
      }),
    ).toEqual({
      ok: true,
      value: {
        title: 'Title',
        slides: [{label: '1절', lines: ['First'], section: 0}],
      },
    });
  });

  it('counts slide JSON structure as well as lyric characters', () => {
    const line = 'a'.repeat(180);
    expect(
      convertTextImport(
        request(Array.from({length: 5000}, () => line).join('\n'), {
          unitsPerSlide: 1,
        }),
      ),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
  });
  it('rejects JSON escaping expansion before offering an unsavable preview', () => {
    expect(convertTextImport(request('\u0000'.repeat(170_000)))).toMatchObject({
      ok: false,
      error: {reason: 'invalid'},
    });
  });

  it('normalizes BOM, CRLF, CR, tabs, and trailing spaces while keeping lyric indentation', () => {
    expect(draft('\uFEFF\r\n  First\tline  \rSecond\tline\t\r\n\r\n')).toEqual({
      title: 'Example.song',
      slides: [{lines: ['  First line', 'Second line'], section: 0}],
    });
  });

  it('trims boundary blank lines before enforcing the line limit', () => {
    const text = Array.from(
      {length: TEXT_IMPORT_LIMITS.lines},
      () => 'Invented',
    ).join('\n');
    const options = {
      unitsPerSlide: TEXT_IMPORT_LIMITS.unitsPerSlide,
      labels: 'off' as const,
    };
    const result = convertTextImport(
      request(` \n\t\n${text}\n\n \t\n`, options),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    expect(result.value.slides.flatMap(slide => slide.lines)).toHaveLength(
      TEXT_IMPORT_LIMITS.lines,
    );
    expect(
      convertTextImport(request(`${text}\nAnother\n`, options)),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      draft(`${'\n'.repeat(TEXT_IMPORT_LIMITS.lines)}Invented`).slides,
    ).toEqual([{lines: ['Invented'], section: 0}]);
  });

  it('groups line breaks without joining across a stanza', () => {
    expect(draft('One\nTwo\nThree\n\nFour\nFive\nSix').slides).toEqual([
      {lines: ['One', 'Two'], section: 0},
      {lines: ['Three'], section: 0},
      {lines: ['Four', 'Five'], section: 0},
      {lines: ['Six'], section: 0},
    ]);
  });

  it('groups paragraphs and preserves their blank separator', () => {
    const text = 'One\nTwo\n\nThree\n\n\nFour\nFive';
    expect(draft(text, {split: 'blankLine', unitsPerSlide: 1}).slides).toEqual([
      {lines: ['One', 'Two'], section: 0},
      {lines: ['Three'], section: 0},
      {lines: ['Four', 'Five'], section: 0},
    ]);
    expect(draft(text, {split: 'blankLine', unitsPerSlide: 2}).slides).toEqual([
      {lines: ['One', 'Two', '', 'Three'], section: 0},
      {lines: ['Four', 'Five'], section: 0},
    ]);
  });

  it('splits a literal symbol inline or on its own line and drops empty units', () => {
    expect(
      draft(' /One / Two\nStill two\n/\n/ Three/ ', {
        split: 'symbol',
        symbol: '/',
        unitsPerSlide: 2,
      }).slides,
    ).toEqual([
      {lines: ['One', 'Two', 'Still two'], section: 0},
      {lines: ['Three'], section: 0},
    ]);
    expect(
      draft('One.*Two.*.*Three', {
        split: 'symbol',
        symbol: '.*',
        unitsPerSlide: 1,
      }).slides,
    ).toEqual([
      {lines: ['One'], section: 0},
      {lines: ['Two'], section: 0},
      {lines: ['Three'], section: 0},
    ]);
  });

  it.each(['lineBreak', 'blankLine', 'symbol'] as const)(
    'starts a new slide at a bracket label in %s mode',
    split => {
      const result = draft('Before\n[ 후렴 ]\nAfter\nAgain\n[Chorus]\nLast', {
        split,
        symbol: '/',
        unitsPerSlide: 100,
      });
      expect(result.slides).toEqual([
        {lines: ['Before'], section: 0},
        {label: '후렴', lines: ['After', 'Again'], section: 1},
        {label: 'Chorus', lines: ['Last'], section: 2},
      ]);
    },
  );

  it('preserves bracket labels across all emitted slides in a candidate group section', () => {
    expect(
      draft('[후렴]\n\nOne\nTwo\nThree\nFour', {unitsPerSlide: 1}).slides,
    ).toEqual([
      {label: '후렴', lines: ['One'], section: 0},
      {label: '후렴', lines: ['Two'], section: 0},
      {label: '후렴', lines: ['Three'], section: 0},
      {label: '후렴', lines: ['Four'], section: 0},
    ]);
    expect(
      draft('[Old]\n[New]\nOne\n[Unused]', {unitsPerSlide: 1}).slides,
    ).toEqual([{label: 'New', lines: ['One'], section: 0}]);
  });

  it('keeps unknown forms and treats all labels as lyrics when detection is off', () => {
    expect(draft('[후렴]\nOne', {labels: 'off'}).slides).toEqual([
      {lines: ['[후렴]', 'One'], section: 0},
    ]);
    expect(
      draft('(Unknown)\nText [후렴]\n[ ]', {unitsPerSlide: 10}).slides,
    ).toEqual([{lines: ['(Unknown)', 'Text [후렴]', '[ ]'], section: 0}]);
  });

  it('always uses a file name stem and keeps the first lyric line', () => {
    expect(draft('First\nSecond', {firstLine: 'title'})).toEqual({
      title: 'Example.song',
      slides: [{lines: ['First', 'Second'], section: 0}],
    });
  });

  it('takes the first nonlabel clipboard line as title and leaves labels for lyrics', () => {
    const value = request('\n[후렴]\n\n  New title \nFirst\nSecond', {
      firstLine: 'title',
    });
    expect(
      convertTextImport({
        ...value,
        source: {source: 'clipboard', fileName: null, text: value.source.text},
      }),
    ).toEqual({
      ok: true,
      value: {
        title: 'New title',
        slides: [{label: '후렴', lines: ['First', 'Second'], section: 0}],
      },
    });
    const lyrics = request('First\nSecond');
    expect(
      convertTextImport({
        ...lyrics,
        source: {source: 'clipboard', fileName: null, text: lyrics.source.text},
      }),
    ).toEqual({
      ok: true,
      value: {title: '', slides: [{lines: ['First', 'Second'], section: 0}]},
    });
  });

  it.each(['', ' \t\n', '[후렴]\n[End]'])(
    'refuses a draft without lyric lines: %j',
    text => {
      expect(convertTextImport(request(text))).toMatchObject({
        ok: false,
        error: {reason: 'empty'},
      });
    },
  );

  it('refuses a clipboard title with no remaining lyrics', () => {
    const value = request('Title', {firstLine: 'title'});
    expect(
      convertTextImport({
        ...value,
        source: {source: 'clipboard', fileName: null, text: 'Title'},
      }),
    ).toMatchObject({ok: false, error: {reason: 'empty'}});
  });

  it('refuses replacement characters in a retained source', () => {
    expect(convertTextImport(request('Bad\uFFFDtext'))).toMatchObject({
      ok: false,
      error: {reason: 'decode-failed'},
    });
  });

  it('bounds input and output without returning a truncated draft', () => {
    for (const value of [
      request('a'.repeat(TEXT_IMPORT_LIMITS.characters + 1)),
      request('a\n'.repeat(TEXT_IMPORT_LIMITS.lines + 1)),
      request('a\n'.repeat(TEXT_IMPORT_LIMITS.slides + 1), {unitsPerSlide: 1}),
      request('/'.repeat(TEXT_IMPORT_LIMITS.units + 1), {
        split: 'symbol',
        symbol: '/',
      }),
      request('One', {unitsPerSlide: TEXT_IMPORT_LIMITS.unitsPerSlide + 1}),
    ]) {
      expect(convertTextImport(value)).toMatchObject({
        ok: false,
        error: {reason: 'invalid'},
      });
    }
  });

  it('rebuilds an immutable retained source without changing it or remembering labels', () => {
    const value = request('[후렴]\nOne\nTwo\nThree', {unitsPerSlide: 1});
    const original = structuredClone(value);
    const first = convertTextImport(value);
    expect(
      convertTextImport({
        ...value,
        options: {...value.options, unitsPerSlide: 2},
      }),
    ).toMatchObject({
      ok: true,
      value: {
        slides: [
          {label: '후렴', lines: ['One', 'Two']},
          {label: '후렴', lines: ['Three']},
        ],
      },
    });
    expect(convertTextImport(value)).toEqual(first);
    expect(value).toEqual(original);
  });

  it('refuses a bracket label exceeding the label length limit', () => {
    const longLabel = `[${'a'.repeat(TEXT_IMPORT_LIMITS.label + 1)}]`;
    expect(convertTextImport(request(`${longLabel}\nLyric line`))).toEqual({
      ok: false,
      error: {
        reason: 'invalid',
        message: 'The text import exceeds its size limit',
      },
    });
  });

  it('refuses an aggregate draft exceeding the draft characters limit', () => {
    const label = `[${'a'.repeat(500)}]`;
    const slides = 'Line\n'.repeat(2500);
    expect(
      convertTextImport(request(`${label}\n${slides}`, {unitsPerSlide: 1})),
    ).toEqual({
      ok: false,
      error: {
        reason: 'invalid',
        message: 'The text import exceeds its size limit',
      },
    });
  });

  it('numbers adjacent sections with identical names apart', () => {
    const text = '[후렴]\nFirst chorus\n[후렴]\nSecond chorus';
    const result = draft(text, {unitsPerSlide: 1});
    expect(result.slides).toEqual([
      {label: '후렴', lines: ['First chorus'], section: 0},
      {label: '후렴', lines: ['Second chorus'], section: 1},
    ]);
  });
});
