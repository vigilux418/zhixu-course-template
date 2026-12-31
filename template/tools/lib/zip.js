'use strict';
/* Write a single-disk ZIP32 archive. Patch local headers after streaming so even
 * readers without data descriptor support see the sizes and CRC up front. */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { createDeflateRaw, crc32 } = require('node:zlib');

const LIMIT = 0xffffffff;
const UTF8 = 1 << 11;
const DEFLATE = 8;

async function writeArchive(fd, entries) {
  if (entries.size >= 0xffff) throw new Error('Too many files for ZIP32.');
  const directory = [];
  let offset = 0;
  function write(data) {
    if (offset + data.length >= LIMIT) throw new Error('The archive exceeds the ZIP32 size limit.');
    for (let i = 0; i < data.length;) {
      const n = fs.writeSync(fd, data, i, data.length - i, offset);
      if (!n) throw new Error('Incomplete ZIP write.');
      offset += n;
      i += n;
    }
  }

  for (const [name, source] of entries) {
    const filename = Buffer.from(name);
    if (filename.length > 0xffff) throw new Error(`ZIP filename too long: ${name}`);
    const start = offset;
    const local = Buffer.alloc(30);
    offset += local.length + filename.length;
    const body = offset;
    let checksum = 0;
    let size = 0;
    await pipeline(
      Buffer.isBuffer(source) ? [source] : fs.createReadStream(source),
      async function* (chunks) {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size >= LIMIT) throw new Error(`File exceeds ZIP32 size limit: ${name}`);
          checksum = crc32(chunk, checksum);
          yield chunk;
        }
      },
      createDeflateRaw(),
      async (chunks) => {
        for await (const chunk of chunks) write(chunk);
      }
    );

    const end = offset;
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8, 6);
    local.writeUInt16LE(DEFLATE, 8);
    local.writeUInt16LE(33, 12); // 1980-01-01, independent of local file timestamps.
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(end - body, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(filename.length, 26);
    offset = start;
    write(local);
    write(filename);
    offset = end;

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20, 4);
    local.copy(record, 6, 4);
    record.writeUInt32LE(start, 42);
    directory.push(record, filename);
  }

  const start = offset;
  for (const part of directory) write(part);
  const trailer = Buffer.alloc(22);
  trailer.writeUInt32LE(0x06054b50);
  trailer.writeUInt16LE(entries.size, 8);
  trailer.writeUInt16LE(entries.size, 10);
  trailer.writeUInt32LE(offset - start, 12);
  trailer.writeUInt32LE(start, 16);
  write(trailer);
  return offset;
}

async function writeZip(target, entries) {
  const temp = path.join(path.dirname(target), `.${randomUUID()}.tmp`);
  const fd = fs.openSync(temp, 'wx');
  try {
    let size;
    try {
      size = await writeArchive(fd, entries);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
    return size;
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

module.exports = { writeZip };
