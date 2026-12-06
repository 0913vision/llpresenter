const LINE_BREAK = /[\r\n\u2028\u2029]/u;

/** Replaces runs of line breaks and surrounding whitespace with a space. */
export function lineBreaksAsSpaces(text: string): string {
  return text.replace(/\s+/gu, space => (LINE_BREAK.test(space) ? ' ' : space));
}

/** Shows a name on one line, keeping its words and their order. */
export function singleLineName(name: string): string {
  return lineBreaksAsSpaces(name).trim();
}
