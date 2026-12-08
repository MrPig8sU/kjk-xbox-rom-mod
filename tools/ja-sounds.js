// Pulls named sounds out of the Xbox Jedi Academy sound bank (sound.bnk + sound.tbl) as PC-style sound/...wav files.
// The table only stores CRC32("d:\base\<path>.wxb") per sound, so names are recovered by hashing every name the
// game's own files (and kjk's source) mention, plus numbered variants. Unmatched sounds are skipped.
// usage: node ja-sounds.js <soundbank folder> <extracted assets folder> <kjk source folder or -> <out folder> <ffmpeg.exe>
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const { spawn } = require('child_process');
const [bankDir, assets, kjkSrc, out, ffmpeg] = process.argv.slice(2);
if (!ffmpeg) { console.error('usage: node ja-sounds.js <soundbank folder> <assets folder> <kjk source|-> <out folder> <ffmpeg.exe>'); process.exit(2); }

const bnk = fs.openSync(path.join(bankDir, 'sound.bnk'), 'r'), tbl = fs.readFileSync(path.join(bankDir, 'sound.tbl'));
const table = new Map();
for (let i = 0; i + 13 <= tbl.length; i += 13) table.set(tbl.readUInt32LE(i), { offset: tbl.readUInt32LE(i + 4), size: tbl.readUInt32LE(i + 8) });

const stems = new Set();
const scan = (dir, skip) => { (function w(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name);
  if (f.isDirectory()) w(p); else if (!skip.test(f.name)) for (const m of fs.readFileSync(p).toString('latin1').matchAll(/sound[\\/][\w\\/.\-]+/gi))
    stems.add(m[0].toLowerCase().replace(/\\/g, '/').replace(/\.(wav|mp3|wxb)$/, '').replace(/[./]+$/, '')); } })(dir); };
scan(assets, /\.(dds|png|glm|gla|md3|mle)$/i);
if (kjkSrc !== '-') {
  if (/\.txt$/i.test(kjkSrc)) for (const l of fs.readFileSync(kjkSrc, 'utf8').split(/\r?\n/)) { if (l.trim()) stems.add(l.trim().toLowerCase()); }   // a saved name list
  else scan(kjkSrc, /\.(png|svg|kjkv|lock)$/i);
}
// numbered siblings: saberhup1 -> saberhup1..20, plus the bare stem
for (const s of [...stems]) { const m = s.match(/^(.*?)(\d+)$/); const base = m ? m[1] : s; stems.add(base); for (let n = 1; n <= 20; n++) { stems.add(base + n); stems.add(base + String(n).padStart(2, '0')); } }

const code = s => zlib.crc32(`d:\\base\\${s}.wxb`.replace(/\//g, '\\')) >>> 0;
const jobs = [];
for (const s of stems) {
  const e = table.get(code(s)); if (!e) continue;
  const to = path.join(out, s + '.wav'); if (fs.existsSync(to)) continue;
  jobs.push([s, e, to]); table.delete(code(s));
}
console.log(`${jobs.length} sounds named (${table.size} of ${tbl.length / 13} left unnamed)`);

let failed = 0;
function run([s, e, to]) {
  return new Promise(res => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const raw = Buffer.alloc(e.size); fs.readSync(bnk, raw, 0, e.size, e.offset);
    const tmp = to + '.xbox.wav'; fs.writeFileSync(tmp, raw);   // Xbox ADPCM WAV -> PCM WAV
    const p = spawn(ffmpeg, ['-v', 'error', '-y', '-i', tmp, '-c:a', 'pcm_s16le', to + '.part.wav'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => err += d);
    p.on('close', c => { fs.unlinkSync(tmp); if (c === 0) fs.renameSync(to + '.part.wav', to); else { failed++; console.error('FAILED', s, err.trim().split('\n').pop()); } res(); });
  });
}
(async () => {
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, async () => { while (jobs.length) await run(jobs.shift()); }));
  console.log('done, failed:', failed);
  const pk3 = process.argv[7];   // optional: pack every sound in <out>/sound into this pk3
  if (pk3) {
    const S = path.join(out, 'sound'), e = [];
    (function w(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name);
      if (f.isDirectory()) w(p); else if (/\.wav$/.test(f.name) && !/\.part\.|\.xbox\./.test(f.name)) e.push(['sound/' + path.relative(S, p).replace(/\\/g, '/'), p]); } })(S);
    require('./zip').writeZip(pk3, e);
    console.log(e.length, 'sounds ->', pk3);
  }
})();
