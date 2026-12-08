// Xbox KOTOR skinned models (characters) -> PC layout.
// The Xbox writer stores a skin node's bone map as int16 (PC: float), its per-vertex bone ids in the MDX
// as 4 x int16 (PC: 4 x float), and its skin header 4 bytes shorter (xoreos model_kotor.cpp readSkin).
// Each skinned mesh node is copied to the end of the MDL with the PC header, its parent's child pointer
// is pointed at the copy, and its vertices are copied to the end of the MDX with float bone ids.
// Dangly meshes (hair, cloth): the Xbox header (24 bytes) has no constraints offset, the constraints follow it
// directly; the PC header (28) starts with that offset. Those nodes are copied the same way.
// Walkmesh (AABB) meshes: the Xbox has no tree pointer, the tree starts right after the mesh header; the PC
// header is that pointer (4 bytes).
const DATA = 12, NODE = 80, SKIN_XBOX = 96;
const FLAG_MESH = 0x20, FLAG_SKIN = 0x40, FLAG_DANGLY = 0x100, FLAG_AABB = 0x200, DANGLY_XBOX = 24;
const XBOX_MARKS = { 4254992: 332, 4285872: 340 };   // geometry-header word -> mesh header size (K1, TSL)

function fixModel(mdl, mdx) {
  if (mdl.length < DATA + 196) return null;
  const meshLen = XBOX_MARKS[mdl.readUInt32LE(DATA)];
  if (!meshLen) return null;
  const u32 = at => mdl.readUInt32LE(DATA + at);
  const skins = [], seen = new Set();
  (function walk(at, slot) {
    if (seen.has(at) || DATA + at + NODE > mdl.length) return; seen.add(at);
    const flags = mdl.readUInt16LE(DATA + at);
    if ((flags & (FLAG_MESH | FLAG_SKIN)) === (FLAG_MESH | FLAG_SKIN)) skins.push({ at, slot, kind: 'skin' });
    else if ((flags & (FLAG_MESH | FLAG_DANGLY)) === (FLAG_MESH | FLAG_DANGLY)) skins.push({ at, slot, kind: 'dangly' });
    else if ((flags & (FLAG_MESH | FLAG_AABB)) === (FLAG_MESH | FLAG_AABB)) skins.push({ at, slot, kind: 'aabb' });
    const kids = u32(at + 44), n = u32(at + 48);
    for (let i = 0; i < n; i++) walk(u32(kids + i * 4), kids + i * 4);
  })(u32(40), -1);
  if (!skins.length) return null;

  const mdlParts = [mdl], mdxParts = mdx ? [mdx] : [];
  let mdlEnd = mdl.length - DATA, mdxEnd = mdx ? mdx.length : 0;
  const patches = [];   // [offset in data, value] for the original MDL
  for (const { at, slot, kind } of skins) {
    if (slot < 0) continue;   // a skin as the root node: never seen in the games
    const mesh = at + NODE, sub = mesh + meshLen;
    if (kind === 'aabb') {
      const node = Buffer.alloc(NODE + meshLen + 4);
      mdl.copy(node, 0, DATA + at, DATA + sub);
      node.writeUInt32LE(sub, NODE + meshLen);   // the tree, right after the Xbox mesh header
      const pad = (4 - (mdlEnd % 4)) % 4; if (pad) { mdlParts.push(Buffer.alloc(pad)); mdlEnd += pad; }
      patches.push([slot, mdlEnd]); mdlParts.push(node); mdlEnd += node.length;
      continue;
    }
    if (kind === 'dangly') {
      const node = Buffer.alloc(NODE + meshLen + DANGLY_XBOX + 4);
      mdl.copy(node, 0, DATA + at, DATA + sub);
      node.writeUInt32LE(sub + DANGLY_XBOX, NODE + meshLen);   // the constraints, right after the Xbox header
      mdl.copy(node, NODE + meshLen + 4, DATA + sub, DATA + sub + DANGLY_XBOX);
      const pad = (4 - (mdlEnd % 4)) % 4; if (pad) { mdlParts.push(Buffer.alloc(pad)); mdlEnd += pad; }
      patches.push([slot, mdlEnd]); mdlParts.push(node); mdlEnd += node.length;
      continue;
    }
    const node = Buffer.alloc(NODE + meshLen + SKIN_XBOX + 4);
    mdl.copy(node, 0, DATA + at, DATA + sub + 8);
    mdl.copy(node, NODE + meshLen + 12, DATA + sub + 8, DATA + sub + SKIN_XBOX);   // PC skin header: 4 more bytes up front
    const s = NODE + meshLen;   // the skin header inside the copy
    const bonesAt = node.readUInt32LE(s + 16), mapAt = node.readUInt32LE(s + 20), count = node.readUInt32LE(s + 24);
    // bone map int16 -> float, after the node copy
    const pad = (4 - (mdlEnd % 4)) % 4; if (pad) { mdlParts.push(Buffer.alloc(pad)); mdlEnd += pad; }
    const newAt = mdlEnd, map = Buffer.alloc(count * 4);
    for (let i = 0; i < count; i++) map.writeFloatLE(mdl.readInt16LE(DATA + mapAt + i * 2), i * 4);
    node.writeUInt32LE(newAt + node.length, s + 20);
    // vertices: bone ids 4 x int16 -> 4 x float, so the stride grows by 8
    const stride = node.readUInt32LE(NODE + 252), verts = node.readUInt16LE(NODE + 304);
    const tail = NODE + meshLen - 8, start = node.readUInt32LE(tail);
    if (mdx && stride && verts && bonesAt + 8 <= stride) {
      const vx = Buffer.alloc(verts * (stride + 8));
      for (let v = 0; v < verts; v++) {
        const from = start + v * stride, to = v * (stride + 8);
        mdx.copy(vx, to, from, from + bonesAt);
        for (let k = 0; k < 4; k++) vx.writeFloatLE(mdx.readInt16LE(from + bonesAt + k * 2), to + bonesAt + k * 4);
        mdx.copy(vx, to + bonesAt + 16, from + bonesAt + 8, from + stride);
      }
      const shift = (o, at) => { const v = node.readUInt32LE(at); if (v !== 0xffffffff && v > bonesAt) node.writeUInt32LE(v + 8, at); };
      for (let i = 0; i < 11; i++) shift(0, NODE + 260 + i * 4);
      shift(0, s + 12);   // bone weights
      node.writeUInt32LE(stride + 8, NODE + 252);
      node.writeUInt32LE(mdxEnd, tail);
      mdxParts.push(vx); mdxEnd += vx.length;
    }
    mdlParts.push(node, map); mdlEnd += node.length + map.length;
    patches.push([slot, newAt]);
  }
  const out = Buffer.concat(mdlParts);
  for (const [o, v] of patches) out.writeUInt32LE(v, DATA + o);
  const outMdx = Buffer.concat(mdxParts);
  out.writeUInt32LE(out.length - DATA, 4);
  if (mdx) out.writeUInt32LE(outMdx.length, 8);
  return { mdl: out, mdx: outMdx, skins: patches.length };
}

// Fixes every MDL/MDX pair in a list of archive entries. nameOf(e) gives an entry's resref.
const MDL = 2002, MDX = 3008;
// Entries are changed in place (an MDL and its MDX can sit in different archives, e.g. mainmenu.rim + mainmenudx.rim,
// so callers may pass several archives' entries at once); a fixed MDL is never fixed twice.
let fixedModels = 0;
const done = new WeakSet();
// each model's MDX as the disc has it, by name: a level may carry an MDL whose MDX is only in the main archive,
// and fixing it against that same MDX gives the same offsets the main archive's fixed copy has
const discMdx = new Map();
function fixModels(entries, nameOf = e => e.name.toLowerCase()) {
  const mdx = new Map();
  for (const e of entries) if (e.type === MDX) { mdx.set(nameOf(e), e); if (!discMdx.has(nameOf(e))) discMdx.set(nameOf(e), e.data); }
  for (const e of entries) {
    if (e.type !== MDL || done.has(e)) continue;
    const x = mdx.get(nameOf(e));   // none here: the main archive's MDX, else none (walkmesh/dangly nodes need none)
    const r = fixModel(e.data, x ? x.data : discMdx.get(nameOf(e)) || null); if (!r) continue;
    e.data = r.mdl; if (x) x.data = r.mdx; done.add(e); fixedModels++;
  }
  return entries;
}

module.exports = { fixModel, fixModels, count: () => fixedModels };

// self-check: node xbox-mdl.js <model.mdl> <model.mdx> [out folder]
if (require.main === module) {
  const fs = require('fs'), path = require('path');
  const [a, b, outDir] = process.argv.slice(2);
  const mdl = fs.readFileSync(a), mdx = fs.readFileSync(b), r = fixModel(mdl, mdx);
  if (!r) { console.log('nothing to fix'); process.exit(0); }
  // re-read every skin the way kjk does (PC layout) and check it
  const d = r.mdl, meshLen = XBOX_MARKS[d.readUInt32LE(DATA)], U = at => d.readUInt32LE(DATA + at);
  (function walk(at) {
    const flags = d.readUInt16LE(DATA + at);
    if ((flags & 0x60) === 0x60) {
      const m = at + NODE, s = m + meshLen, n = U(s + 24), stride = U(m + 252), verts = d.readUInt16LE(DATA + m + 304);
      const map = Array.from({ length: n }, (_, i) => d.readFloatLE(DATA + U(s + 20) + i * 4));
      const start = U(m + meshLen - 8); let bad = 0, wsum = 0;
      for (let v = 0; v < verts; v++) {
        const o = start + v * stride;
        for (let k = 0; k < 4; k++) { const id = r.mdx.readFloatLE(o + U(s + 16) + k * 4); if (!(Number.isInteger(id) && id >= -1 && id < n)) bad++; wsum += r.mdx.readFloatLE(o + U(s + 12) + k * 4); }
      }
      if (start + verts * stride > r.mdx.length || DATA + U(s + 20) + n * 4 > d.length) throw new Error('out of range at node ' + at);
      console.log(`skin node @${at}: ${verts} verts, ${n} bones, map ${map.slice(0, 6).join(',')}..., bad ids ${bad}, avg weight sum ${(wsum / verts).toFixed(3)}`);
      if (bad) process.exitCode = 1;
    }
    for (let i = 0; i < U(at + 48); i++) walk(U(U(at + 44) + i * 4));
  })(U(40));
  console.log('skins fixed:', r.skins, 'mdl', mdl.length, '->', d.length, 'mdx', mdx.length, '->', r.mdx.length);
  if (outDir) { fs.writeFileSync(path.join(outDir, path.basename(a)), d); fs.writeFileSync(path.join(outDir, path.basename(b)), r.mdx); }
}
