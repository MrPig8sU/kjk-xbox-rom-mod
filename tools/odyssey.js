// Readers and writers for KOTOR's archives (KEY/BIF, ERF/MOD, RIM), enough to repack them.
const fs = require('fs');

const sig = b => b.toString('latin1', 0, 8);
const resref = (b, o) => b.toString('latin1', o, o + 16).replace(/\0.*$/s, '');

// BIF: variable resources only (KOTOR has no fixed ones)
function readBif(buf) {
  if (!/^BIFFV1/.test(sig(buf))) throw new Error('not a BIF: ' + sig(buf));
  const n = buf.readUInt32LE(8), t = buf.readUInt32LE(16), out = [];
  for (let i = 0; i < n; i++) {
    const o = t + i * 16;
    out.push({ id: buf.readUInt32LE(o), offset: buf.readUInt32LE(o + 4), size: buf.readUInt32LE(o + 8), type: buf.readUInt32LE(o + 12) });
  }
  return out;
}
// entries: [{id, type, data}] in the original order (KEY ids name the index, so order must not change)
function writeBif(entries) {
  const head = 20, table = entries.length * 16;
  let at = head + table; const parts = [];
  const hdr = Buffer.alloc(head + table);
  hdr.write('BIFFV1  ', 0, 'latin1'); hdr.writeUInt32LE(entries.length, 8); hdr.writeUInt32LE(0, 12); hdr.writeUInt32LE(head, 16);
  entries.forEach((e, i) => {
    const o = head + i * 16;
    hdr.writeUInt32LE(e.id, o); hdr.writeUInt32LE(at, o + 4); hdr.writeUInt32LE(e.data.length, o + 8); hdr.writeUInt32LE(e.type, o + 12);
    parts.push(e.data); at += e.data.length;
    const pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; }
  });
  return Buffer.concat([hdr, ...parts]);
}

// ERF / MOD: [{name, type, data}]
function readErf(buf) {
  const s = sig(buf);
  if (!/^(ERF |MOD |SAV |HAK )V1\.0/.test(s)) throw new Error('not an ERF: ' + s);
  const n = buf.readUInt32LE(16), keys = buf.readUInt32LE(24), res = buf.readUInt32LE(28), out = [];
  for (let i = 0; i < n; i++) {
    const k = keys + i * 24, r = res + i * 8, off = buf.readUInt32LE(r), size = buf.readUInt32LE(r + 4);
    out.push({ name: resref(buf, k), type: buf.readUInt16LE(k + 20), data: buf.subarray(off, off + size) });
  }
  return { kind: s.slice(0, 4), entries: out, header: buf.subarray(0, 160), locstr: buf.subarray(buf.readUInt32LE(20), buf.readUInt32LE(20) + buf.readUInt32LE(12)), langs: buf.readUInt32LE(8) };
}
function writeErf(kind, entries, from) {
  const head = 160, loc = from ? from.locstr : Buffer.alloc(0), keys = head + loc.length, res = keys + entries.length * 24;
  let at = res + entries.length * 8;
  const h = Buffer.alloc(at);
  if (from) from.header.copy(h, 0, 0, 160); else h.write('ERF ', 0, 'latin1');
  h.write(kind.padEnd(4), 0, 'latin1'); h.write('V1.0', 4, 'latin1');
  h.writeUInt32LE(from ? from.langs : 0, 8); h.writeUInt32LE(loc.length, 12); h.writeUInt32LE(entries.length, 16);
  h.writeUInt32LE(head, 20); h.writeUInt32LE(keys, 24); h.writeUInt32LE(res, 28);
  loc.copy(h, head);
  entries.forEach((e, i) => {
    const k = keys + i * 24, r = res + i * 8;
    h.write(e.name.slice(0, 16), k, 'latin1'); h.writeUInt32LE(i, k + 16); h.writeUInt16LE(e.type, k + 20);
    h.writeUInt32LE(at, r); h.writeUInt32LE(e.data.length, r + 4); at += e.data.length;
  });
  return Buffer.concat([h, ...entries.map(e => e.data)]);
}

// RIM: [{name, type, data}]
function readRim(buf) {
  if (!/^RIM V1\.0/.test(sig(buf))) throw new Error('not a RIM: ' + sig(buf));
  const n = buf.readUInt32LE(12), keys = buf.readUInt32LE(16) || 120, out = [];
  for (let i = 0; i < n; i++) {
    const k = keys + i * 32, off = buf.readUInt32LE(k + 24), size = buf.readUInt32LE(k + 28);
    out.push({ name: resref(buf, k), type: buf.readUInt32LE(k + 16), data: buf.subarray(off, off + size) });
  }
  return { entries: out };
}
function writeRim(entries) {
  const head = 120, keys = head; let at = keys + entries.length * 32;
  const h = Buffer.alloc(at);
  h.write('RIM V1.0', 0, 'latin1'); h.writeUInt32LE(entries.length, 12); h.writeUInt32LE(keys, 16);
  const parts = [];
  entries.forEach((e, i) => {
    const k = keys + i * 32;
    h.write(e.name.slice(0, 16), k, 'latin1'); h.writeUInt32LE(e.type, k + 16); h.writeUInt32LE(i, k + 20);
    h.writeUInt32LE(at, k + 24); h.writeUInt32LE(e.data.length, k + 28);
    parts.push(e.data); at += e.data.length;
    const pad = (16 - (at % 16)) % 16; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; }
  });
  return Buffer.concat([h, ...parts]);
}

// KEY: the BIF names and the resource keys
function readKey(buf) {
  const nb = buf.readUInt32LE(8), nk = buf.readUInt32LE(12), ft = buf.readUInt32LE(16), kt = buf.readUInt32LE(20);
  const bifs = [], keys = [];
  for (let i = 0; i < nb; i++) {
    const o = ft + i * 12, no = buf.readUInt32LE(o + 4), ns = buf.readUInt16LE(o + 8);
    bifs.push({ size: buf.readUInt32LE(o), nameOffset: no, nameSize: ns, name: buf.toString('latin1', no, no + ns).replace(/\0.*$/s, '') });
  }
  for (let i = 0; i < nk; i++) { const o = kt + i * 22; keys.push({ name: resref(buf, o), type: buf.readUInt16LE(o + 16), id: buf.readUInt32LE(o + 18) }); }
  return { bifs, keys };
}

const TYPES = { 1: 'bmp', 3: 'tga', 4: 'wav', 2002: 'mdl', 2017: '2da', 2022: 'txi', 2029: 'dlg', 3006: 'tpc', 3007: 'mdx', 3008: 'mdx' };

module.exports = { readBif, writeBif, readErf, writeErf, readRim, writeRim, readKey, TYPES, sig };
