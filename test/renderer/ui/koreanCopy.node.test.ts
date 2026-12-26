import {globSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import ts from 'typescript';
import {expect, it} from 'vitest';

const SOURCE = resolve(import.meta.dirname, '../../../src');
const INFORMAL_ENDING =
  /(?:세요|어요|아요|나요|가요|까요|네요|해요|에요|예요)(?:[.?!](?=\s|$)|\s*$)/u;

function informalSentences(path: string): string[] {
  const file = ts.createSourceFile(
    path,
    readFileSync(resolve(SOURCE, path), 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const matches: string[] = [];
  function visit(node: ts.Node): void {
    const text = ts.isTemplateSpan(node)
      ? node.literal.text
      : ts.isStringLiteralLike(node) || ts.isJsxText(node)
        ? node.text
        : undefined;
    if (text !== undefined && INFORMAL_ENDING.test(text)) {
      const {line} = file.getLineAndCharacterOfPosition(node.getStart(file));
      matches.push(`${path}:${line + 1}: ${text.trim()}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return matches;
}

it('uses 합니다체 in Korean UI sentences throughout main and renderer', () => {
  const paths = globSync(
    ['main/**/*.ts', 'renderer/**/*.ts', 'renderer/**/*.tsx'],
    {cwd: SOURCE},
  );
  expect(paths).not.toHaveLength(0);
  expect(paths.flatMap(informalSentences).sort()).toEqual([]);
});
