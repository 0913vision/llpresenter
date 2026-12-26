import {expect, it} from 'vitest';
import {readArchive, writeArchive} from '@main/import/bundle/archive';
it('round trips UTF-8 names and rejects corrupt data', () => {
  const files = new Map([['Media/사진.png', Buffer.from('data')]]);
  const bytes = writeArchive(files);
  expect(readArchive(bytes)).toEqual(files);
  bytes[14 + 16 + Buffer.byteLength('Media/사진.png')] = 255;
  expect(() => readArchive(bytes)).toThrow();
});
it('rejects oversized entries before inflation', () => {
  const bytes = writeArchive(new Map([['bundle.json', Buffer.from('{}')]]));
  bytes.writeUInt32LE(0xffffffff, bytes.readUInt32LE(bytes.length - 6) + 24);
  expect(() => readArchive(bytes)).toThrow();
});
