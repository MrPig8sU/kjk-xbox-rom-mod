// Extracts an Xbox Jedi Academy / Jedi Outcast GOB+GFC archive pair (Vicarious Visions' format, read as Raven's goblib does).
// usage: node gob-extract.js <path without extension, e.g. ...\base\assets> <outDir>
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const [base, out] = process.argv.slice(2);
if (!base || !out) { console.error('usage: node gob-extract.js <archive path without .gob/.gfc> <outDir>'); process.exit(2); }

const gfc = fs.readFileSync(base + '.gfc'), gob = fs.openSync(base + '.gob', 'r');
if (gfc.readUInt32BE(0) !== 0x8008) throw new Error('not a GFC file');
const nBlocks = gfc.readUInt32BE(8), nFiles = gfc.readUInt32BE(12);
const blocks = [];
for (let i = 0, o = 16; i < nBlocks; i++, o += 12) blocks.push({ size: gfc.readUInt32BE(o), offset: gfc.readUInt32BE(o + 4), next: gfc.readUInt32BE(o + 8) });
let o = 16 + nBlocks * 12 + nBlocks * 4;   // block table, then block CRCs (skipped)
const basic = [];
for (let i = 0; i < nFiles; i++, o += 12) basic.push({ hash: gfc.readUInt32BE(o), size: gfc.readUInt32BE(o + 4), block: gfc.readUInt32BE(o + 8) });
const names = [];
for (let i = 0; i < nFiles; i++, o += 104) names.push(gfc.toString('latin1', o, o + 96).replace(/\0.*$/s, ''));

function block(i) {
  const b = blocks[i], buf = Buffer.alloc(b.size);
  fs.readSync(gob, buf, 0, b.size, b.offset);
  if (buf.toString('latin1', 0, 4) !== 'STBL') throw new Error(`block ${i}: no start marker`);
  const tag = String.fromCharCode(buf[4]);
  let body = buf.subarray(5);
  if (body.toString('latin1', body.length - 4) === 'ENBL') body = body.subarray(0, body.length - 4);
  if (tag === 'z') return zlib.inflateSync(body, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  if (tag === 'n' || tag === '0') return body;   // stored
  throw new Error(`block ${i}: unknown codec '${tag}'`);
}

let done = 0, bytes = 0, bad = 0;
for (let f = 0; f < nFiles; f++) {
  const rel = names[f].replace(/\\/g, '/').replace(/^[a-z]:\/?/i, '').replace(/^\/+/, '');
  if (!rel || rel.split('/').includes('..')) { bad++; continue; }   // never write outside outDir
  try {
    const parts = []; let got = 0, b = basic[f].block, guard = 0;
    while (b < nBlocks && got < basic[f].size && guard++ < nBlocks) { const d = block(b); parts.push(d); got += d.length; b = blocks[b].next; }
    const data = Buffer.concat(parts).subarray(0, basic[f].size);
    if (data.length !== basic[f].size) throw new Error(`short: ${data.length} of ${basic[f].size}`);
    const to = path.join(out, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data);
    done++; bytes += data.length;
  } catch (e) { bad++; console.error('FAILED', rel, e.message); }
}
console.log(`${done} files, ${(bytes / 1e6).toFixed(0)} MB -> ${out}; ${bad} failed`);
