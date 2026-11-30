import { inflateRawSync } from 'node:zlib';

/** Inspect generated test archives only; this is not an import parser for user DOCX files. */
export function wordArchive(input: Uint8Array) {
  const bytes = Buffer.from(input);
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('Missing ZIP directory');
  const entries = new Map<string, string>();
  const count = bytes.readUInt16LE(end + 10);
  let position = bytes.readUInt32LE(end + 16);
  if (count > 128) throw new Error('Unexpected generated archive size');
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(position) !== 0x02014b50) throw new Error('Invalid ZIP directory');
    const method = bytes.readUInt16LE(position + 10),
      size = bytes.readUInt32LE(position + 20);
    const nameLength = bytes.readUInt16LE(position + 28),
      extra = bytes.readUInt16LE(position + 30),
      comment = bytes.readUInt16LE(position + 32);
    const local = bytes.readUInt32LE(position + 42);
    const name = bytes.subarray(position + 46, position + 46 + nameLength).toString('utf8');
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const compressed = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('Unexpected ZIP compression');
    const data =
      method === 8 ? inflateRawSync(compressed, { maxOutputLength: 4 * 1024 * 1024 }) : compressed;
    entries.set(name, data.toString('utf8'));
    position += 46 + nameLength + extra + comment;
  }
  return entries;
}
