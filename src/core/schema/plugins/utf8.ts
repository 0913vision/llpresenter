/** Counts UTF-8 bytes without an encoder in the sandboxed preload. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const first = character.charCodeAt(0);
    if (first < 0x80) bytes += 1;
    else if (first < 0x800) bytes += 2;
    else bytes += character.length === 2 ? 4 : 3;
  }
  return bytes;
}
