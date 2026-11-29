import {templateTokens} from '@core/theme';
import type {ThemeFile, ThemeTextElement} from '@core/schema/screens/theme';

export function draftBox(
  element: Pick<ThemeTextElement, 'content'>,
  theme: Pick<ThemeFile, 'boxes'>,
): string | undefined {
  const tokens = [...templateTokens(element.content)];
  if (tokens.length !== 1) return undefined;
  const name = tokens[0];
  return theme.boxes.some(box => box.name === name && box.default === undefined)
    ? name
    : undefined;
}
