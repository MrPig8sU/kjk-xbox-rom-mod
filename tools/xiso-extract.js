// Copies every file out of an Xbox disc image (XDVDFS / xiso) into a folder. The image is only read.
// usage: node xiso-extract.js <image.iso> <outDir>
const fs = require('fs'), path = require('path');
const [iso, out] = process.argv.slice(2);
if (!iso || !out) { console.error('usage: node xiso-extract.js <image.iso> <outDir>'); process.exit(2); }
const fd = fs.openSync(iso, 'r');
const rd = (o, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, o); return b; };
// plain xiso has the volume header at 0x10000; full redump images carry a video partition first
let base = -1;
for (const off of [0, 0x18300000, 0xFD90000, 0x2080000]) if (rd(off + 0x10000, 20).toString() === 'MICROSOFT*XBOX*MEDIA') { base = off; break; }
if (base < 0) { console.error('not an Xbox disc image'); process.exit(1); }
const vh = rd(base + 0x10000, 36);
let files = 0, bytes = 0;
function copy(sector, size, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size === size) return;   // already done (re-runs resume)
  const w = fs.openSync(dest, 'w'), CH = 8 << 20, buf = Buffer.alloc(CH);
  for (let done = 0; done < size;) {
    const n = Math.min(CH, size - done);
    fs.readSync(fd, buf, 0, n, base + sector * 2048 + done); fs.writeSync(w, buf, 0, n); done += n;
  }
  fs.closeSync(w);
}
function walk(sector, size, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (!size) return;
  const d = rd(base + sector * 2048, size), seen = new Set();
  (function node(o) {
    if (o + 14 > size || seen.has(o)) return; seen.add(o);
    const left = d.readUInt16LE(o), right = d.readUInt16LE(o + 2);
    if (left === 0xFFFF) return;   // padding
    const s = d.readUInt32LE(o + 4), z = d.readUInt32LE(o + 8), attr = d[o + 12], n = d[o + 13];
    const name = d.toString('latin1', o + 14, o + 14 + n);
    if (/[\\/:]|^\.\.?$/.test(name)) throw new Error('bad name in image: ' + name);   // never write outside outDir
    const p = path.join(dir, name);
    if (attr & 0x10) walk(s, z, p); else { copy(s, z, p); files++; bytes += z; }
    if (left) node(left * 4);
    if (right) node(right * 4);
  })(0);
}
walk(vh.readUInt32LE(20), vh.readUInt32LE(24), path.resolve(out));
console.log(`${files} files, ${(bytes / 1e9).toFixed(2)} GB -> ${out}`);
