import {globSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import ts from 'typescript';
import {expect, it} from 'vitest';
import {hasIcon} from '@renderer/ui/iconAssets';

const SOURCE = resolve(import.meta.dirname, '../../../src/renderer/src');

function initializerOf(node: ts.Node): ts.Expression | undefined {
  if (ts.isPropertyAssignment(node)) {
    const {name, initializer} = node;
    return (ts.isIdentifier(name) || ts.isStringLiteral(name)) &&
      name.text === 'icon'
      ? initializer
      : undefined;
  }
  if (!ts.isJsxAttribute(node) || !ts.isIdentifier(node.name)) return undefined;
  const {tagName} = node.parent.parent;
  const isIconName =
    node.name.text === 'name' &&
    ts.isIdentifier(tagName) &&
    tagName.text === 'Icon';
  if (
    node.name.text !== 'icon' &&
    node.name.text !== 'pressedIcon' &&
    !isIconName
  ) {
    return undefined;
  }
  const {initializer} = node;
  return initializer && ts.isJsxExpression(initializer)
    ? initializer.expression
    : initializer;
}

function literalNames(value: ts.Expression | undefined): string[] {
  if (value === undefined) return [];
  if (ts.isStringLiteralLike(value)) return [value.text];
  if (ts.isConditionalExpression(value)) {
    return [...literalNames(value.whenTrue), ...literalNames(value.whenFalse)];
  }
  return [];
}

function unresolvedIcons(path: string): string[] {
  const file = ts.createSourceFile(
    path,
    readFileSync(join(SOURCE, path), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const missing: string[] = [];
  function visit(node: ts.Node): void {
    for (const name of literalNames(initializerOf(node))) {
      if (hasIcon(name)) continue;
      const {line} = file.getLineAndCharacterOfPosition(node.getStart(file));
      missing.push(`${path}:${line + 1}: ${name}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return missing;
}

it('resolves literal renderer icon names to packaged SVGs', () => {
  const paths = globSync(['**/*.ts', '**/*.tsx'], {cwd: SOURCE});
  expect(paths).not.toHaveLength(0);
  expect(paths.flatMap(unresolvedIcons).sort()).toEqual([]);
});
