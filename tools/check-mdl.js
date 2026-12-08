// Reads every model (MDL/MDX) of a converted KOTOR folder the way kjk's reader walks it (crates/fmt_odyssey/src/mdl.rs)
// and reports the ones whose offsets point outside the file, grouped by what broke.
// usage: node check-mdl.js <converted game folder>
const fs = require('fs'), path = require('path'), O = require('./odyssey');
const root = process.argv[2];
if (!root) { console.error('usage: node check-mdl.js <converted game folder>'); process.exit(2); }
const MDL = 2002, MDX = 3008, DATA = 12;
const TSL_MARKS = [4285200, 4285872];
const KNOWN = [0x1, 0x3, 0x5, 0x9, 0x11, 0x21, 0x61, 0xa1, 0x121, 0x221, 0x401, 0x821];

function check(mdl, mdx) {
  const tsl = TSL_MARKS.includes(mdl.readUInt32LE(DATA)), meshLen = tsl ? 340 : 332;
  const need = (at, n, what) => { if (at < 0 || DATA + at + n > mdl.length) throw new Error(what); };
  const u32 = at => { need(at, 4, 'u32'); return mdl.readUInt32LE(DATA + at); };
  const arr = (at, each, what) => { const o = u32(at), n = u32(at + 4); if (n) need(o, n * each, what); return [o, n]; };
  const seen = new Set();
  function aabb(at, depth) {
    if (depth > 64) throw new Error('aabb depth');
    need(at, 40, 'aabb node');
    const l = u32(at + 24), r = u32(at + 28), face = mdl.readInt32LE(DATA + at + 32);
    if (face === -1 && l !== 0xffffffff && r !== 0xffffffff) { aabb(l, depth + 1); aabb(r, depth + 1); }
  }
  function node(at, depth) {
    if (depth > 128 || seen.has(at)) return; seen.add(at);
    need(at, 80, 'node header');
    const flags = mdl.readUInt16LE(DATA + at);
    if (!KNOWN.includes(flags)) return;
    const kids = arr(at + 44, 4, 'children'); arr(at + 56, 16, 'controller keys'); arr(at + 68, 4, 'controller data');
    let sub = at + 80;
    if (flags & 0x2) sub += 92;
    if (flags & 0x4) sub += 224;
    if (flags & 0x10) sub += 36;
    if (flags & 0x20) {
      const m = sub; need(m, meshLen, 'mesh header');
      const faces = arr(m + 8, 32, 'faces'), idx = arr(m + 188, 4, 'index offsets');
      const stride = u32(m + 252), verts = mdl.readUInt16LE(DATA + m + 304);
      const tail = m + meshLen - 8, start = u32(tail);
      if (stride && verts && !(flags & 0x800) && start + verts * stride > mdx.length) throw new Error('mdx vertices');
      if (idx[1] && faces[1]) need(u32(idx[0]), faces[1] * 6, 'indices');
      let s = m + meshLen;
      if (flags & 0x40) {
        const w = u32(s + 12), b = u32(s + 16), map = u32(s + 20), n = u32(s + 24);
        need(map, n * 4, 'skin bone map'); need(u32(s + 28), n * 16, 'skin q'); need(u32(s + 40), n * 12, 'skin t');
        if (verts && stride && (w + 16 > stride || b + 16 > stride)) throw new Error('skin mdx fields');
        s += 100;
      }
      if (flags & 0x80) s += 56;
      if (flags & 0x100) { const c = arr(s, 4, 'dangly constraints'); need(u32(s + 24), c[1] * 12, 'dangly positions'); s += 28; }
      if (flags & 0x200) aabb(u32(s), 0);
    }
    for (let i = 0; i < kids[1]; i++) node(u32(kids[0] + i * 4), depth + 1);
  }
  node(u32(40), 0);
  const anims = arr(80 + 8, 4, 'animations');
  for (let i = 0; i < anims[1]; i++) { const a = u32(anims[0] + i * 4); need(a, 136, 'animation header'); node(u32(a + 40), 0); }
}

// every archive, grouped the way kjk pairs MDL and MDX (same name, any archive of the group)
const groups = [];
const rd = p => { const b = fs.readFileSync(p); return O.sig(b).startsWith('RIM ') ? O.readRim(b).entries : O.readErf(b).entries; };
const key = O.readKey(fs.readFileSync(path.join(root, 'chitin.key')));
const bifEntries = [];
key.bifs.forEach((b, i) => {
  const buf = fs.readFileSync(path.join(root, b.name.replace(/\\/g, '/').toLowerCase()));
  const names = new Map(key.keys.filter(k => k.id >>> 20 === i).map(k => [(k.id & 0xfffff) + '.' + k.type, k.name]));
  for (const e of O.readBif(buf)) if (e.type === MDL || e.type === MDX) bifEntries.push({ name: names.get((e.id & 0xfffff) + '.' + e.type) || '?', type: e.type, data: buf.subarray(e.offset, e.offset + e.size) });
});
const tp = fs.readdirSync(path.join(root, 'texturepacks')).filter(f => /tpa/.test(f)).flatMap(f => rd(path.join(root, 'texturepacks', f)));
const rims = fs.readdirSync(path.join(root, 'rims')).flatMap(f => rd(path.join(root, 'rims', f)));
groups.push(['global', [...bifEntries, ...tp, ...rims]]);
const mods = new Map();
for (const f of fs.readdirSync(path.join(root, 'modules'))) {
  const m = f.toLowerCase().replace(/(_s|_dlg)?\.(rim|erf|mod)$/, '');
  if (!mods.has(m)) mods.set(m, []); mods.get(m).push(...rd(path.join(root, 'modules', f)));
}
for (const [m, list] of mods) groups.push([m, list]);

const problems = new Map(); let total = 0;
const globalMdx = new Map(groups[0][1].filter(e => e.type === MDX).map(e => [e.name.toLowerCase(), e.data]));   // kjk falls back to it
for (const [g, list] of groups) {
  const mdx = new Map(list.filter(e => e.type === MDX).map(e => [e.name.toLowerCase(), e.data]));
  const done = new Set();
  for (const e of list) {
    if (e.type !== MDL || done.has(e.name.toLowerCase())) continue; done.add(e.name.toLowerCase());
    total++;
    try { check(e.data, mdx.get(e.name.toLowerCase()) || globalMdx.get(e.name.toLowerCase()) || Buffer.alloc(0)); }
    catch (err) { const k = err.message; if (!problems.has(k)) problems.set(k, []); problems.get(k).push(`${g}:${e.name}`); }
  }
}
console.log(`${total} models read, ${[...problems.values()].reduce((a, b) => a + b.length, 0)} with problems`);
for (const [k, v] of problems) console.log(`  ${k}: ${v.length}  e.g. ${v.slice(0, 5).join(' ')}`);
process.exitCode = problems.size ? 1 : 0;
