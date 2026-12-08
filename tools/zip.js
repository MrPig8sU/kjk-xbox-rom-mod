// Minimal ZIP writer (deflate, forward-slash names) for PK3 archives. entries: [[nameInZip, fileOnDisk]]
const fs = require('fs'), zlib = require('zlib');

function writeZip(file, entries) {
  const fd = fs.openSync(file, 'w'), central = [];
  let at = 0;
  const put = b => { fs.writeSync(fd, b); at += b.length; };
  for (const [name, from] of entries) {
    const data = fs.readFileSync(from), crc = zlib.crc32(data) >>> 0;
    let body = zlib.deflateRawSync(data, { level: 6 }), method = 8;
    if (body.length >= data.length) { body = data; method = 0; }
    const n = Buffer.from(name, 'latin1'), off = at;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(method, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    put(h); put(n); put(body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(off, 42);
    central.push(c, n);
  }
  const cdStart = at;
  for (const b of central) put(b);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(at - cdStart, 12); e.writeUInt32LE(cdStart, 16);
  put(e); fs.closeSync(fd);
}

module.exports = { writeZip };
