// Turns the files of an Xbox KOTOR / KOTOR II disc (extracted by xiso-extract.js) into a PC-style game folder kjk reads.
// usage: node kotor-convert.js <extracted disc folder> <output folder> <ffmpeg.exe> [--skip-audio]
// The extracted folder is only read. Re-running resumes: finished audio files are kept.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const O = require('./odyssey'), M = require('./xbox-mdl');

const [src, out, ffmpeg] = process.argv.slice(2);
const skipAudio = process.argv.includes('--skip-audio');
if (!src || !out || !ffmpeg) { console.error('usage: node kotor-convert.js <disc folder> <output folder> <ffmpeg.exe> [--skip-audio]'); process.exit(2); }

const TXB = 3006, TPC = 3007;
// kjk loads these from rims/ (vfs resolver GLOBAL_RIMS); other loose global RIMs go into the extra pack below
const GLOBAL_RIMS = ['mainmenu', 'mainmenudx', 'legal', 'legaldx', 'global', 'subglobaldx', 'miniglobaldx', 'globaldx', 'chargen', 'chargendx'];

// case-insensitive child lookup (the discs mix "Modules", "StreamVoice", ...)
const child = (dir, name) => { if (!fs.existsSync(dir)) return null; const f = fs.readdirSync(dir).find(n => n.toLowerCase() === name.toLowerCase()); return f ? path.join(dir, f) : null; };
const mk = d => (fs.mkdirSync(d, { recursive: true }), d);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// Xbox swizzle: texel (x, y) sits at the index made by interleaving x's and y's bits, x first
function unswizzle(src, w, h, bpp) {
  const dst = Buffer.alloc(w * h * bpp);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let off = 0, shift = 0;
    for (let b = 1; b < w || b < h; b <<= 1) {
      if (b < w) { if (x & b) off |= 1 << shift; shift++; }
      if (b < h) { if (y & b) off |= 1 << shift; shift++; }
    }
    src.copy(dst, (y * w + x) * bpp, off * bpp, off * bpp + bpp);
  }
  return dst;
}

// TXB -> TPC. Xbox TXBs already use the TPC header and DXT data; only encoding 0x0C (swizzled BGRA) needs real work.
let swizzled = 0;
function txbToTpc(d) {
  if (d.length < 128 || d.readUInt32LE(0) !== 0 || d[12] !== 0x0c) return d;
  const w = d.readUInt16LE(8), h = d.readUInt16LE(10), mips = Math.max(1, d[13]);
  const cube = h === w * 6, layers = cube ? 6 : 1, lh = cube ? w : h;
  const parts = [Buffer.from(d.subarray(0, 128))]; let at = 128;
  for (let l = 0; l < layers; l++) for (let m = 0; m < mips; m++) {
    const mw = Math.max(1, w >> m), mh = Math.max(1, lh >> m), n = mw * mh * 4;
    if (at + n > d.length) break;
    const px = unswizzle(d.subarray(at, at + n), mw, mh, 4);
    for (let i = 0; i < n; i += 4) { const b = px[i]; px[i] = px[i + 2]; px[i + 2] = b; }   // BGRA -> RGBA
    parts.push(px); at += n;
  }
  parts.push(d.subarray(at));   // the TXI text after the pixels
  parts[0][12] = 4;             // uncompressed RGBA
  swizzled++;
  return Buffer.concat(parts);
}
const { xboxToPcm } = require('./xbox-adpcm');
let sounds = 0;
const pcm = e => { const d = xboxToPcm(e.data); if (!d) return e; sounds++; return { ...e, data: d }; };   // Xbox ADPCM sound effects -> PCM
const fix = e => e.type === TXB ? { ...e, type: TPC, data: txbToTpc(e.data) } : e.type === 4 ? pcm(e) : e;

const read = p => { const b = fs.readFileSync(p), s = O.sig(b); return s.startsWith('RIM ') ? O.readRim(b).entries : O.readErf(b).entries; };
const writeRim = (p, entries) => fs.writeFileSync(p, O.writeRim(M.fixModels(entries).map(fix)));

// ---------- 1. chitin.key + BIFs ----------
mk(out);
const keyBuf = Buffer.from(fs.readFileSync(child(src, 'chitin.key')));
const key = O.readKey(keyBuf);
for (let i = 0, kt = keyBuf.readUInt32LE(20); i < key.keys.length; i++) if (keyBuf.readUInt16LE(kt + i * 22 + 16) === TXB) keyBuf.writeUInt16LE(TPC, kt + i * 22 + 16);
for (const [i, b] of key.bifs.entries()) {
  const rel = b.name.replace(/\\/g, '/');
  const from = child(path.join(src, path.dirname(rel)), path.basename(rel));
  const to = path.join(mk(path.join(out, path.dirname(rel).toLowerCase())), path.basename(rel).toLowerCase());
  const buf = fs.readFileSync(from);
  const names = new Map(key.keys.filter(k => k.id >>> 20 === i).map(k => [(k.id & 0xfffff) + '.' + k.type, k.name.toLowerCase()]));
  const res = O.readBif(buf).map(e => ({ id: e.id, type: e.type, data: buf.subarray(e.offset, e.offset + e.size) }));
  const bif = O.writeBif(M.fixModels(res, e => names.get((e.id & 0xfffff) + '.' + e.type) ?? String(e.id)).map(fix));
  fs.writeFileSync(to, bif);
  keyBuf.writeUInt32LE(bif.length, keyBuf.readUInt32LE(16) + i * 12);   // the KEY records each BIF's size
  log('bif', rel);
}
fs.writeFileSync(path.join(out, 'chitin.key'), keyBuf);
fs.copyFileSync(child(src, 'dialog.tlk'), path.join(out, 'dialog.tlk'));

// ---------- 2. modules: <m>.rim, <m>_s.rim (+ the Xbox-only <m>_a.rim / <m>_adx.rim folded in), <m>_dlg.erf ----------
const modSrc = child(src, 'modules'), rimSrc = child(src, 'rimsxbox'), modOut = mk(path.join(out, 'modules'));
const modules = new Set(fs.readdirSync(modSrc).filter(f => /\.rim$/i.test(f) && !/_s\.rim$/i.test(f)).map(f => f.slice(0, -4).toLowerCase()));
const rimFiles = rimSrc ? fs.readdirSync(rimSrc) : [];
const areaOf = m => rimFiles.filter(f => new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_a(dx)?\\.rim$`, 'i').test(f));
const used = new Set();
for (const f of fs.readdirSync(modSrc)) {
  const lower = f.toLowerCase(), p = path.join(modSrc, f);
  if (/_s\.rim$/.test(lower)) continue;
  if (/\.rim$/.test(lower)) {
    const m = lower.slice(0, -4);
    const main = read(p);
    const s = child(modSrc, m + '_s.rim'), names = new Set(), all = [];
    for (const part of [s, ...areaOf(m).map(a => path.join(rimSrc, a))].filter(Boolean)) {
      for (const e of read(part)) { const k = e.name.toLowerCase() + '.' + e.type; if (!names.has(k)) { names.add(k); all.push(e); } }
      if (part !== s) used.add(path.basename(part).toLowerCase());
    }
    M.fixModels([...main, ...all]);   // a model's MDL and MDX may sit in different parts
    writeRim(path.join(modOut, lower), main);
    writeRim(path.join(modOut, m + '_s.rim'), all);
  } else if (/\.(erf|mod)$/.test(lower)) {
    const b = fs.readFileSync(p), erf = O.readErf(b);
    fs.writeFileSync(path.join(modOut, lower), O.writeErf(erf.kind, M.fixModels(erf.entries).map(fix), erf));
  }
}
log('modules', modules.size);

// ---------- 3. global RIMs, lips, and one extra pack for the Xbox-only archives ----------
const extra = [], extraNames = new Set();
const addExtra = entries => { for (const e of entries) { const k = e.name.toLowerCase() + '.' + e.type; if (!extraNames.has(k)) { extraNames.add(k); extra.push(e); } } };
const rimsOut = mk(path.join(out, 'rims')), globals = new Map();
for (const f of rimFiles) {
  const lower = f.toLowerCase(); if (used.has(lower)) continue;
  if (GLOBAL_RIMS.includes(lower.slice(0, -4))) globals.set(lower, read(path.join(rimSrc, f)));
  else addExtra(read(path.join(rimSrc, f)));
}
M.fixModels([...globals.values()].flat());   // mainmenu.rim holds the MDL, mainmenudx.rim its MDX
for (const [lower, entries] of globals) writeRim(path.join(rimsOut, lower), entries);
const lipSrc = child(src, 'lips');
if (lipSrc) { const lo = mk(path.join(out, 'lips')); for (const f of fs.readdirSync(lipSrc)) { const b = fs.readFileSync(path.join(lipSrc, f)), e = O.readErf(b); fs.writeFileSync(path.join(lo, f.toLowerCase()), O.writeErf(e.kind, e.entries.map(fix), e)); } }
// loose top-level ERF/RIM archives and SuperModels: the Xbox loads them globally, kjk reads texture packs globally
for (const dir of [src, child(src, 'supermodels')].filter(Boolean)) for (const f of fs.readdirSync(dir)) if (/\.(erf|rim)$/i.test(f) && fs.statSync(path.join(dir, f)).isFile()) addExtra(read(path.join(dir, f)));
const tp = mk(path.join(out, 'texturepacks')), pack = path.join(tp, 'swpc_tex_tpa.erf');
fs.writeFileSync(pack, O.writeErf('ERF ', M.fixModels(extra).map(fix)));
for (const q of ['tpb', 'tpc']) { const p = path.join(tp, `swpc_tex_${q}.erf`); if (!fs.existsSync(p)) fs.linkSync(pack, p); }   // same pack at every texture quality
mk(path.join(out, 'override'));
log('extra pack', extra.length, 'resources;', 'swizzled textures fixed:', swizzled, 'models fixed:', M.count(), 'sounds decoded:', sounds);

// ---------- 4. movies (Xbox .xmv kept as is under a .bik name: kjk hands non-Bink movies to ffmpeg) ----------
const movSrc = child(src, 'movies'), movOut = mk(path.join(out, 'movies'));
if (movSrc) for (const f of fs.readdirSync(movSrc)) {
  const to = path.join(movOut, f.toLowerCase().replace(/\.(xmv|bik)$/, '.bik'));
  if (!fs.existsSync(to)) fs.copyFileSync(path.join(movSrc, f), to);
}

// ---------- 5. audio: WMA and Xbox ADPCM -> PCM WAV ----------
const jobs = [], queued = new Set();
const isPcm = p => { const b = Buffer.alloc(64); const fd = fs.openSync(p, 'r'); fs.readSync(fd, b, 0, 64, 0); fs.closeSync(fd);
  const i = b.indexOf('fmt '); return b.toString('latin1', 0, 4) === 'RIFF' && i >= 0 && b.readUInt16LE(i + 8) === 1; };
function audio(from, toDir) {
  for (const f of fs.readdirSync(from, { withFileTypes: true })) {
    const p = path.join(from, f.name);
    if (f.isDirectory()) { audio(p, path.join(toDir, f.name.toLowerCase())); continue; }
    const to = path.join(toDir, f.name.toLowerCase().replace(/\.(wma|wav)$/, '.wav'));
    if (fs.existsSync(to) || queued.has(to)) continue;   // some tracks are on the disc as both .wav and .wma
    queued.add(to); mk(toDir);
    if (/\.wav$/i.test(f.name) && isPcm(p)) fs.copyFileSync(p, to);
    else if (/\.(wma|wav)$/i.test(f.name)) jobs.push([p, to]);
  }
}
const voice = child(src, 'streamvoice') ? 'streamvoice' : 'streamwaves';   // K2 / K1 names, which tell kjk the game apart
for (const [from, to] of [[voice, voice], ['streammusic', 'streammusic'], ['streamsounds', 'streamsounds']]) {
  const s = child(src, from); if (s) audio(s, path.join(out, to));
}
if (skipAudio) { log('audio skipped:', jobs.length, 'files left'); process.exit(0); }
log('audio to convert:', jobs.length);
let done = 0, failed = 0; const total = jobs.length;
function run([from, to]) {
  return new Promise(res => {
    const tmp = to + '.part.wav';
    const p = spawn(ffmpeg, ['-v', 'error', '-y', '-i', from, '-c:a', 'pcm_s16le', tmp], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => err += d);
    p.on('close', code => {
      if (code === 0) {
        // a virus scanner can hold a fresh file for a moment: retry, and leave it for the next run if it stays locked
        let ok = false;
        for (let i = 0; i < 20 && !ok; i++) { try { fs.renameSync(tmp, to); ok = true; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); } }
        if (!ok) { failed++; console.error('LOCKED (re-run to finish)', to); }
      } else { failed++; try { fs.unlinkSync(tmp); } catch {} console.error('FAILED', from, err.trim().split('\n').pop()); }
      if (++done % 1000 === 0) log('audio', done, '/', total);
      res();
    });
  });
}
(async () => {
  const workers = Array.from({ length: Math.max(2, os.cpus().length - 2) }, async () => { while (jobs.length) await run(jobs.shift()); });
  await Promise.all(workers);
  log('audio done:', done, 'failed:', failed);
})();
