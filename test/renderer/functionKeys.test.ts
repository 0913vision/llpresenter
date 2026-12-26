import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import ts from 'typescript';
import {expect, it} from 'vitest';

const shortcutModules = new Set([
  'ui/keys/commandDispatcher.ts',
  'ui/menus/contextMenu.ts',
]);

function comparisons(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(join('src/renderer/src', file), 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const matches: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isBinaryExpression(node) || ts.isSwitchStatement(node)) {
      const operands = ts.isBinaryExpression(node)
        ? [node.left, node.right]
        : [
            node.expression,
            ...node.caseBlock.clauses
              .filter(ts.isCaseClause)
              .map(clause => clause.expression),
          ];
      const hasKey = operands.some(
        value =>
          ts.isPropertyAccessExpression(value) &&
          ['key', 'code'].includes(value.name.text),
      );
      const hasFunctionKey = operands.some(
        value =>
          ts.isStringLiteralLike(value) &&
          /^F(?:[1-9]|1[0-2])$/.test(value.text),
      );
      if (hasKey && hasFunctionKey) {
        const {line} = source.getLineAndCharacterOfPosition(
          node.getStart(source),
        );
        matches.push(`${file}:${line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return matches;
}

it('reserves function key comparisons for shortcut modules', () => {
  const files = ['features', 'ui'].flatMap(folder =>
    readdirSync(join('src/renderer/src', folder), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter(name => /[.]tsx?$/.test(name))
      .map(name => `${folder}/${name.replace(/\\/g, '/')}`),
  );
  expect(
    files.filter(file => !shortcutModules.has(file)).flatMap(comparisons),
  ).toEqual([]);
});
