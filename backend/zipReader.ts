import zlib from 'node:zlib';

export interface ZipEntry {
  name: string;
  data: Buffer;
}

const MAX_ENTRY_BYTES = 25 * 1024 * 1024; // 25 MB safety limit per entry
const MAX_TOTAL_BYTES = 60 * 1024 * 1024; // 60 MB safety limit per archive

/**
 * Minimal, dependency-free, in-memory ZIP reader using Node's built-in zlib.
 * Supports method 0 (stored) and method 8 (deflate) with strict size guards.
 */
export function readZipEntries(zipBuffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  if (zipBuffer.length < 22) return entries;

  // Locate End of Central Directory signature (0x06054b50) from the tail
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65558);
  for (let i = zipBuffer.length - 22; i >= minOffset; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return entries;

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  let ptr = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < entryCount && ptr + 46 <= zipBuffer.length; i += 1) {
    const sig = zipBuffer.readUInt32LE(ptr);
    if (sig !== 0x02014b50) break;

    const method = zipBuffer.readUInt16LE(ptr + 10);
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(ptr + 24);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);

    const rawName = zipBuffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    // Ignore directories or unsafe traversal paths
    if (rawName.endsWith('/') || rawName.includes('..')) continue;
    if (uncompressedSize > MAX_ENTRY_BYTES) continue;
    if (localHeaderOffset + 30 > zipBuffer.length) continue;

    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) continue;

    const slice = zipBuffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    try {
      if (method === 0) {
        data = Buffer.from(slice);
      } else if (method === 8) {
        data = zlib.inflateRawSync(slice, { maxOutputLength: MAX_ENTRY_BYTES });
      } else {
        continue;
      }
    } catch {
      continue;
    }

    totalUncompressed += data.length;
    if (totalUncompressed > MAX_TOTAL_BYTES) break;

    entries.push({ name: rawName, data });
  }

  return entries;
}
