// A zip that is the same, byte for byte, whenever and wherever the same files are packed: sorted names, one
// fixed date and no compression, which could differ between Node versions.
import fs from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";

const DATE = 0x5a21; // 1 January 2025
const MADE_BY_UNIX = 3 << 8 | 20;
const FILE_MODE = 0o100644 * 0x10000;

function filesIn(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

/** folder is put in front of every name, so that unpacking makes one folder. Empty for none. */
export function zipFolder(dir, folder = "") {
  const parts = [];
  const index = [];
  let offset = 0;
  const files = filesIn(dir);
  for (const file of files) {
    const data = fs.readFileSync(path.join(dir, file));
    const name = Buffer.from(folder ? `${folder}/${file}` : file);
    // The fields both headers share: version needed, flags, method, time, date, checksum, sizes, name and extra lengths.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(DATE, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); // comment length, disk, internal attributes, external attributes, offset
    tail.writeUInt32LE(FILE_MODE, 6);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.from("PK\x01\x02"), Buffer.from([MADE_BY_UNIX & 255, MADE_BY_UNIX >> 8]), shared, tail, name);
    parts.push(Buffer.from("PK\x03\x04"), shared, name, data);
    offset += 4 + shared.length + name.length + data.length;
  }
  const central = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}
