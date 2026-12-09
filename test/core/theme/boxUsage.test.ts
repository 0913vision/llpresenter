import {describe, expect, it} from 'vitest';
import {createScreenId} from '@core/schema/common/ids';
import type {
  OwnThemeScreen,
  ThemeFile,
  ThemeTextElement,
} from '@core/schema/screens/theme';
import {lostThemeBoxes, shownThemeBoxes} from '@core/theme/boxUsage';
import {changeBox, removeBox} from '@core/theme/boxes';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {builtIn} from '@fixtures/core/themeOutput';

const title = builtIn(BUILT_IN_THEME_IDS.title);
const extra = createScreenId('00000000-0000-4000-8000-000000000100');
const otherScreens = [{id: extra, kind: 'stage'}] as const;
function textFixture(): ThemeTextElement {
  const {audience} = title.screens;
  const text =
    audience.mode === 'own'
      ? audience.elements.find(element => element.kind === 'text')
      : undefined;
  if (text === undefined) throw new Error('Missing text fixture');
  return text;
}
const sampleText = textFixture();

function layout(...content: string[]): OwnThemeScreen {
  return {mode: 'own', elements: [{...sampleText, content}]};
}

const before: ThemeFile = {
  ...title,
  boxes: [
    {name: '제목', rows: 'one'},
    {name: '본문', rows: 'many'},
  ],
  screens: {
    audience: layout('{본문}', '{(제목)} {미등록}'),
    stage: {mode: 'empty'},
    broadcast: {mode: 'same', as: 'audience'},
  },
  others: {[extra]: {mode: 'same', as: 'broadcast'}},
};

describe('theme box usage', () => {
  it('resolves own, linked, empty, and additional layouts', () => {
    expect(shownThemeBoxes(before, otherScreens)).toEqual(
      new Map([
        ['audience', ['제목', '본문']],
        ['stage', []],
        ['broadcast', ['제목', '본문']],
        [extra, ['제목', '본문']],
      ]),
    );
  });

  it('reports all lost boxes once per affected screen', () => {
    const after = {
      ...before,
      screens: {...before.screens, audience: layout('Plain text')},
    };
    expect(lostThemeBoxes(before, after, otherScreens)).toEqual(
      new Map([
        ['audience', ['제목', '본문']],
        ['broadcast', ['제목', '본문']],
        [extra, ['제목', '본문']],
      ]),
    );
  });

  it('uses the primary layout when an additional layout is removed', () => {
    const customized = {...before, others: {[extra]: layout('{본문}')}};
    const {others: _others, ...inherited} = customized;
    expect(lostThemeBoxes(customized, inherited, otherScreens)).toEqual(
      new Map([[extra, ['본문']]]),
    );
    const sameBox = {
      ...inherited,
      screens: {...inherited.screens, stage: layout('{본문}')},
    };
    expect(lostThemeBoxes(customized, sameBox, otherScreens).size).toBe(0);
  });

  it('detects when a new additional layout stops showing an inherited box', () => {
    const {others: _others, ...rest} = before;
    const inherited = {
      ...rest,
      screens: {...rest.screens, stage: layout('{본문}')},
    };
    const customized: ThemeFile = {
      ...inherited,
      others: {[extra]: {mode: 'empty'}},
    };
    expect(lostThemeBoxes(inherited, customized, otherScreens)).toEqual(
      new Map([[extra, ['본문']]]),
    );
  });

  it('keeps tokens with surrounding text and ignores boxes removed or renamed in the list', () => {
    const kept = {
      ...before,
      screens: {
        ...before.screens,
        audience: layout('{본문} 아멘', '{(제목)}'),
      },
    };
    expect(lostThemeBoxes(before, kept, otherScreens).size).toBe(0);
    expect(
      lostThemeBoxes(before, removeBox(before, '본문'), otherScreens).size,
    ).toBe(0);
    const renamed = changeBox(before, '본문', box => ({...box, name: '내용'}));
    expect(lostThemeBoxes(before, renamed, otherScreens).size).toBe(0);
  });

  it('counts text fallbacks and ignores the next slide phrase for current box usage', () => {
    const fallback: ThemeTextElement = {
      ...sampleText,
      content: ['{제목}'],
      empty: {content: ['{본문}'], color: '#ffffff'},
    };
    const theme: ThemeFile = {
      ...before,
      next: {content: ['{제목}']},
      screens: {
        ...before.screens,
        audience: {mode: 'own', elements: [fallback]},
        stage: {mode: 'own', elements: [{...sampleText, kind: 'next'}]},
      },
    };
    const after = {
      ...theme,
      screens: {...theme.screens, audience: layout('{본문}')},
    };
    expect(shownThemeBoxes(theme, []).get('stage')).toEqual([]);
    expect(lostThemeBoxes(theme, after, []).get('audience')).toEqual(['제목']);
  });
});
