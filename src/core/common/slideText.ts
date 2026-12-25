/** Line breaks and invisible controls that cannot be edited as drawn glyphs. */
export function normalizeSlideText(text: string): string {
  return text
    .replace(/\r\n?|[\v\f]/gu, '\n')
    .replace(/[\u200b-\u200d\u2060\ufeff]/gu, '');
}
