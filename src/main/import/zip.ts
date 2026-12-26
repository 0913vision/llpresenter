import {crc32, inflateRawSync} from 'node:zlib';
export class ZipSizeError extends Error {}
interface Limits {
  readonly bytes: number;
  readonly entries: number;
  readonly inflatedBytes: number;
  readonly file?: number;
  readonly xmlBytes?: number;
}

interface Entry {
  readonly flags: number;
  readonly method: number;
  readonly compressed: number;
  readonly inflated: number;
  readonly offset: number;
  readonly crc: number;
}

/** A bounded, read-only ZIP directory. */
export class Zip {
  private readonly entries = new Map<string, Entry>();
  private readonly total: number = 0;

  constructor(
    private readonly bytes: Buffer,
    private readonly limits: Limits,
  ) {
    if (bytes.length > limits.bytes || bytes.length < 22) {
      throw new Error('Invalid ZIP archive');
    }
    let end = bytes.length - 22;
    const minimum = Math.max(0, bytes.length - 22 - 65535);
    while (end >= minimum && bytes.readUInt32LE(end) !== 0x06054b50) end--;
    if (
      end < minimum ||
      end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length
    ) {
      throw new Error('Invalid ZIP archive');
    }
    const count = bytes.readUInt16LE(end + 10);
    const size = bytes.readUInt32LE(end + 12);
    let position = bytes.readUInt32LE(end + 16);
    if (
      bytes.readUInt16LE(end + 4) !== 0 ||
      bytes.readUInt16LE(end + 6) !== 0 ||
      bytes.readUInt16LE(end + 8) !== count ||
      position + size !== end
    ) {
      throw new Error('Invalid ZIP directory');
    }
    if (count > limits.entries) throw new ZipSizeError('Too many ZIP entries');
    for (let index = 0; index < count; index++) {
      if (position + 46 > end || bytes.readUInt32LE(position) !== 0x02014b50) {
        throw new Error('Invalid ZIP directory');
      }
      const flags = bytes.readUInt16LE(position + 8);
      const method = bytes.readUInt16LE(position + 10);
      const compressed = bytes.readUInt32LE(position + 20);
      const inflated = bytes.readUInt32LE(position + 24);
      const nameLength = bytes.readUInt16LE(position + 28);
      const next =
        position +
        46 +
        nameLength +
        bytes.readUInt16LE(position + 30) +
        bytes.readUInt16LE(position + 32);
      if (
        next > end ||
        (flags & 0x41) !== 0 ||
        (method !== 0 && method !== 8)
      ) {
        throw new Error('Unsupported ZIP archive');
      }
      const name = bytes.toString(
        'utf8',
        position + 46,
        position + 46 + nameLength,
      );
      if (this.entries.has(name)) {
        throw new Error('Duplicate ZIP archive entry');
      }
      this.total += inflated;
      if (
        inflated > (limits.file ?? Infinity) ||
        this.total > limits.inflatedBytes ||
        (/\.(xml|rels)$/i.test(name) &&
          inflated > (limits.xmlBytes ?? Infinity))
      ) {
        throw new ZipSizeError('ZIP archive exceeds its size limit');
      }
      this.entries.set(name, {
        flags,
        method,
        compressed,
        inflated,
        crc: bytes.readUInt32LE(position + 16),
        offset: bytes.readUInt32LE(position + 42),
      });
      position = next;
    }
    if (position !== end) throw new Error('Invalid ZIP directory');
  }

  names() {
    return this.entries.keys();
  }
  read(name: string, maximum = this.limits.inflatedBytes): Buffer | undefined {
    const entry = this.entries.get(name);
    if (entry === undefined) return undefined;
    if (entry.inflated > maximum) return undefined;
    const {offset} = entry;
    if (
      offset + 30 > this.bytes.length ||
      this.bytes.readUInt32LE(offset) !== 0x04034b50 ||
      this.bytes.readUInt16LE(offset + 6) !== entry.flags ||
      this.bytes.readUInt16LE(offset + 8) !== entry.method
    ) {
      throw new Error('Invalid ZIP entry');
    }
    const nameEnd = offset + 30 + this.bytes.readUInt16LE(offset + 26);
    if (this.bytes.toString('utf8', offset + 30, nameEnd) !== name) {
      throw new Error('Invalid ZIP entry name');
    }
    if (
      this.limits.file !== undefined &&
      (entry.flags & 8) === 0 &&
      (this.bytes.readUInt32LE(offset + 14) !== entry.crc ||
        this.bytes.readUInt32LE(offset + 18) !== entry.compressed ||
        this.bytes.readUInt32LE(offset + 22) !== entry.inflated)
    ) {
      throw new Error('Invalid ZIP entry header');
    }
    const start =
      offset +
      30 +
      this.bytes.readUInt16LE(offset + 26) +
      this.bytes.readUInt16LE(offset + 28);
    if (start + entry.compressed > this.bytes.length) {
      throw new Error('Invalid ZIP entry');
    }
    const compressed = this.bytes.subarray(start, start + entry.compressed);
    const result =
      entry.method === 0
        ? compressed
        : inflateRawSync(compressed, {
            maxOutputLength: Math.max(1, entry.inflated),
          });
    if (result.length !== entry.inflated || crc32(result) !== entry.crc) {
      throw new Error('Invalid ZIP entry size');
    }
    return result;
  }
}
