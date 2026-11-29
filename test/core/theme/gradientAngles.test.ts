import {expect, it} from 'vitest';
import {themeOfFile, type ThemeFill} from '@core/schema/screens/theme';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';

/** Every gradient fill of a shape in the built-in themes, by theme name. */
function shapeGradients(): ReadonlyArray<readonly [string, ThemeFill]> {
  return BUILT_IN_THEMES.flatMap(theme =>
    Object.values(theme.screens).flatMap(screen =>
      screen.mode === 'own'
        ? screen.elements.flatMap(element =>
            element.kind === 'shape' && 'stops' in element.fill
              ? [[theme.name, element.fill] as const]
              : [],
          )
        : [],
    ),
  );
}

it('runs every shape gradient of the built-in themes left to right, at the angle a background takes for it', () => {
  const gradients = shapeGradients();

  expect(gradients.length).toBeGreaterThanOrEqual(4);
  expect(
    gradients.map(([name, fill]) => [name, 'angle' in fill && fill.angle]),
  ).toEqual(gradients.map(([name]) => [name, 0]));
});

it('takes a shape gradient angle from 0 to 359 only, like a background', () => {
  const theme = BUILT_IN_THEMES.find(found => found.purpose === 'title');
  if (theme === undefined) throw new Error('No title theme');
  const withAngle = (angle: number): unknown => {
    const value: unknown = JSON.parse(
      JSON.stringify(theme).replace(
        /"angle":0,"stops"/u,
        `"angle":${angle},"stops"`,
      ),
    );
    return value;
  };

  expect(() => themeOfFile(withAngle(359))).not.toThrow();
  expect(() => themeOfFile(withAngle(360))).toThrow();
  expect(() => themeOfFile(withAngle(-90))).toThrow();
});
