import {crc32, deflateRawSync} from 'node:zlib';
import {
  BUNDLE_LIMITS as limits,
  bundlePath,
} from '@core/schema/services/bundle';
import {Zip, ZipSizeError} from '../zip';

export class BundleSizeError extends ZipSizeError {}
function checkSize(path: string, size: number, total: number) {
  if (
    size > (path.startsWith('Media/') ? limits.file : limits.json) ||
    total > limits.inflatedBytes
  ) {
    throw new BundleSizeError();
  }
}

export function readArchive(bytes: Buffer) {
  if (bytes.length > limits.bytes) throw new BundleSizeError();
  const zip = new Zip(bytes, limits);
  const files = new Map<string, Buffer>();
  for (const path of zip.names()) {
    if (!bundlePath(path)) throw new Error('Invalid bundle path');
    const data = zip.read(
      path,
      path.startsWith('Media/') ? limits.file : limits.json,
    );
    if (!data) throw new BundleSizeError();
    files.set(path, data);
  }
  return files;
}

/** ZIP32, UTF-8 filenames, no descriptor or extra fields. */
export function writeArchive(files: ReadonlyMap<string, Buffer>) {
  if (files.size > limits.entries) throw new BundleSizeError();
  const body: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0,
    total = 0;
  for (const [path, bytes] of files) {
    if (!bundlePath(path)) throw new Error('Invalid bundle path');
    total += bytes.length;
    checkSize(path, bytes.length, total);
    const name = Buffer.from(path);
    const packed = deflateRawSync(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4);
    central.writeUInt32LE(offset, 42);
    body.push(local, name, packed);
    directory.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  if (offset + index.length + end.length > limits.bytes) {
    throw new BundleSizeError();
  }
  return Buffer.concat([...body, index, end]);
}
