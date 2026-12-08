// Xbox Jedi Academy Ghoul2 meshes (.glm) -> PC layout.
// Everything but the vertices matches the PC format. An Xbox vertex is 24 bytes: normal as 3 bytes ((b-128)/127)
// + pad, position as 3 x int16 (/64), an int16 and 4 bytes the PC format has no place for, then the PC weight
// word and 4 low weight bytes as they are. Texture coordinates are 2 x int16 (/16384). The PC vertex is 32 bytes
// (normal 3f, position 3f, weight word, 4 bytes) and its texture coordinates 2 floats.
const HEADER = 164, SURF = 40, XV = 24, XUV = 4;

// returns the PC file, or null when the file is not the Xbox form
function fixGlm(b) {
  if (b.length < HEADER || b.toString('latin1', 0, 4) !== '2LGM' || b.readInt32LE(4) !== 6) return null;
  const nLods = b.readInt32LE(144), lodsAt = b.readInt32LE(148), nSurf = b.readInt32LE(152);
  const surfaces = [];   // per LOD: [{ at, nv, nt, nr, ... }]
  let xbox = false, pc = false;
  for (let l = 0, lod = lodsAt; l < nLods; l++) {
    const list = [];
    for (let s = 0; s < nSurf; s++) {
      const at = lod + 4 + b.readInt32LE(lod + 4 + s * 4);
      const nv = b.readInt32LE(at + 12), ov = b.readInt32LE(at + 16), nt = b.readInt32LE(at + 20), ot = b.readInt32LE(at + 24);
      const nr = b.readInt32LE(at + 28), or = b.readInt32LE(at + 32);
      if (nv) { const per = (or - ov) / nv; if (per === XV + XUV) xbox = true; else if (per === 40) pc = true; }
      list.push({ at, nv, ov, nt, ot, nr, or });
    }
    surfaces.push(list);
    lod += b.readInt32LE(lod);
  }
  if (!xbox || pc) return null;

  const parts = [b.subarray(0, lodsAt)];
  let pos = lodsAt;
  for (const list of surfaces) {
    const lodStart = pos, table = Buffer.alloc(4 + nSurf * 4), body = [];
    let off = table.length;   // from the LOD start
    list.forEach((s, i) => {
      const head = Buffer.from(b.subarray(s.at, s.at + SURF));
      const tris = b.subarray(s.at + s.ot, s.at + s.ot + s.nt * 12);
      const verts = Buffer.alloc(s.nv * 32), uvs = Buffer.alloc(s.nv * 8);
      const vx = s.at + s.ov, ux = vx + s.nv * XV;
      for (let v = 0; v < s.nv; v++) {
        const o = vx + v * XV, d = v * 32;
        for (let k = 0; k < 3; k++) verts.writeFloatLE((b[o + k] - 128) / 127, d + k * 4);
        for (let k = 0; k < 3; k++) verts.writeFloatLE(b.readInt16LE(o + 4 + k * 2) / 64, d + 12 + k * 4);
        b.copy(verts, d + 24, o + 16, o + 24);   // weight word + low weight bytes
        uvs.writeFloatLE(b.readInt16LE(ux + v * XUV) / 16384, v * 8);
        uvs.writeFloatLE(b.readInt16LE(ux + v * XUV + 2) / 16384, v * 8 + 4);
      }
      const refs = b.subarray(s.at + s.or, s.at + s.or + s.nr * 4);
      table.writeInt32LE(off - 4, 4 + i * 4);   // offsets are from the table, which starts 4 bytes into the LOD
      head.writeInt32LE(-(lodStart + off), 8);   // back to the file header
      head.writeInt32LE(SURF, 24);
      head.writeInt32LE(SURF + tris.length, 16);
      head.writeInt32LE(SURF + tris.length + verts.length + uvs.length, 32);
      const size = SURF + tris.length + verts.length + uvs.length + refs.length;
      head.writeInt32LE(size, 36);
      body.push(head, tris, verts, uvs, refs);
      off += size;
    });
    table.writeInt32LE(off, 0);   // LOD end, from the LOD start
    parts.push(table, ...body);
    pos += off;
  }
  const out = Buffer.concat(parts);
  out.writeInt32LE(out.length, 156 + 4);   // ofsEnd (after ofsSurfHierarchy)
  return out;
}
module.exports = { fixGlm };

// self-check: node glm-xbox.js <model.glm> [out.glm] — re-reads the result the way kjk does
if (require.main === module) {
  const fs = require('fs');
  const src = fs.readFileSync(process.argv[2]), b = fixGlm(src);
  if (!b) { console.log('not an Xbox GLM'); process.exit(0); }
  const nLods = b.readInt32LE(144), nSurf = b.readInt32LE(152);
  let lod = b.readInt32LE(148), bad = 0, verts = 0, mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let l = 0; l < nLods; l++) {
    for (let s = 0; s < nSurf; s++) {
      const at = lod + 4 + b.readInt32LE(lod + 4 + s * 4), nv = b.readInt32LE(at + 12), va = at + b.readInt32LE(at + 16);
      const nt = b.readInt32LE(at + 20), ta = at + b.readInt32LE(at + 24), ra = at + b.readInt32LE(at + 32);
      if (va + nv * 40 > b.length || ra + b.readInt32LE(at + 28) * 4 > b.length) throw new Error(`surface ${s} of LOD ${l} runs past the file`);
      for (let t = 0; t < nt * 3; t++) if (b.readUInt32LE(ta + t * 4) >= nv) bad++;
      for (let v = 0; v < nv; v++) {
        const o = va + v * 32, n = [0, 4, 8].map(k => b.readFloatLE(o + k)), len = Math.hypot(...n);
        if (Math.abs(len - 1) > 0.05) bad++;
        if (l === 0) for (let k = 0; k < 3; k++) { const p = b.readFloatLE(o + 12 + k * 4); mn[k] = Math.min(mn[k], p); mx[k] = Math.max(mx[k], p); }
        const u = b.readFloatLE(va + nv * 32 + v * 8); if (u < -0.01 || u > 1.01) bad++;
      }
      verts += nv;
    }
    lod += b.readInt32LE(lod);
  }
  if (b.readInt32LE(160) !== b.length) throw new Error('ofsEnd');
  console.log(`${src.length} -> ${b.length} bytes, ${verts} vertices, problems ${bad}, LOD0 box ${mn.map(v => v.toFixed(1))} .. ${mx.map(v => v.toFixed(1))}`);
  if (bad) process.exitCode = 1;
  if (process.argv[3]) fs.writeFileSync(process.argv[3], b);
}
