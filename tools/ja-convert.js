// Turns the files gob-extract.js pulled out of the Xbox Jedi Academy disc into a PC-style base/assets0.pk3 kjk reads.
// usage: node ja-convert.js <extracted assets folder> <output game folder> <ffmpeg.exe>
// Xbox textures are .dds (DXT1/DXT5); kjk looks for .tga/.jpg/.png, so each becomes a .png. Models (.glm) get PC vertices
// (glm-xbox.js). Everything else goes in as is.
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const { spawn } = require('child_process');
const { writeZip } = require('./zip'), { fixGlm } = require('./glm-xbox');

const [src, out, ffmpeg] = process.argv.slice(2);
if (!src || !out || !ffmpeg) { console.error('usage: node ja-convert.js <extracted folder> <output folder> <ffmpeg.exe>'); process.exit(2); }
const stage = path.join(out, '..', path.basename(out) + '-stage');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : files.push(p); } })(src);

const jobs = [];
for (const p of files) {
  const rel = path.relative(src, p).toLowerCase();
  if (rel.endsWith('.dds')) { const to = path.join(stage, rel.replace(/\.dds$/, '.png')); if (!fs.existsSync(to)) jobs.push([p, to]); }
}
log('textures to convert:', jobs.length);

let failed = 0;
function run([from, to]) {
  return new Promise(res => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const p = spawn(ffmpeg, ['-v', 'error', '-y', '-i', from, '-frames:v', '1', to + '.part.png'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => err += d);
    p.on('close', code => {
      if (code === 0) fs.renameSync(to + '.part.png', to); else { failed++; console.error('FAILED', from, err.trim().split('\n').pop()); }
      res();
    });
  });
}

(async () => {
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, async () => { while (jobs.length) await run(jobs.shift()); }));
  log('textures done, failed:', failed);
  const entries = []; let glms = 0;
  for (const p of files) {
    const rel = path.relative(src, p).toLowerCase().replace(/\\/g, '/');
    if (rel.endsWith('.dds')) {
      const png = path.join(stage, rel.replace(/\.dds$/, '.png'));
      if (fs.existsSync(png)) entries.push([rel.replace(/\.dds$/, '.png'), png]);
    } else if (rel.endsWith('.glm')) {   // Xbox Ghoul2 vertices -> PC layout
      const fixed = fixGlm(fs.readFileSync(p));
      if (!fixed) { entries.push([rel, p]); continue; }
      const to = path.join(stage, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, fixed);
      entries.push([rel, to]); glms++;
    } else entries.push([rel, p]);
  }
  log('models converted:', glms);
  const base = path.join(out, 'base'); fs.mkdirSync(base, { recursive: true });
  writeZip(path.join(base, 'assets0.pk3'), entries);
  log('assets0.pk3:', entries.length, 'files');
})();
