import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';

const utf8 = 1 << 11;
const dosDate = 33;

export function sourceZip(entries, blobPath, readEntry) {
  const records = [];
  let offset = 0;
  let directoryLength = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    if (name.length > 0xffff || entry.size > 0xffffffff) throw new Error('ZIP dosya sınırı aşıldı.');
    records.push({ ...entry, name, filename: entry.data ? undefined : blobPath(entry.hash, entry.size) });
    offset += 30 + name.length + entry.size;
    directoryLength += 46 + name.length;
  }
  const bytes = offset + directoryLength + 22;
  if (records.length > 0xffff || bytes > 0xffffffff) throw new Error('ZIP proje sınırı aşıldı.');

  async function* archive() {
    let position = 0;
    for (const record of records) {
      const data = record.data ?? await readEntry?.(record, record.filename);
      const length = data?.length ?? record.size;
      if (length > record.size) throw new Error('ZIP kaynak düzenlemesi dosya boyutunu artırdı.');
      record.offset = position;
      record.size = length;
      if (data) record.crc = crc32(data);
      position += 30 + record.name.length + length;
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(utf8, 6);
      header.writeUInt16LE(dosDate, 12);
      header.writeUInt32LE(record.crc, 14);
      header.writeUInt32LE(record.size, 18);
      header.writeUInt32LE(record.size, 22);
      header.writeUInt16LE(record.name.length, 26);
      yield header;
      yield record.name;
      if (data) yield data;
      else yield* createReadStream(record.filename);
    }
    for (const record of records) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(utf8, 8);
      header.writeUInt16LE(dosDate, 14);
      header.writeUInt32LE(record.crc, 16);
      header.writeUInt32LE(record.size, 20);
      header.writeUInt32LE(record.size, 24);
      header.writeUInt16LE(record.name.length, 28);
      header.writeUInt32LE(record.offset, 42);
      yield header;
      yield record.name;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(records.length, 8);
    end.writeUInt16LE(records.length, 10);
    end.writeUInt32LE(directoryLength, 12);
    end.writeUInt32LE(position, 16);
    yield end;
  }

  return { bytes: readEntry ? undefined : bytes, stream: Readable.from(archive(), { objectMode: false }) };
}
