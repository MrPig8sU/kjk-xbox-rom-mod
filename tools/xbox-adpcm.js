// Xbox ADPCM WAV (format 0x69) -> 16-bit PCM WAV. Xbox ADPCM is IMA ADPCM in 36-byte blocks per channel:
// a 4-byte header (first sample, step index, pad) then 32 bytes of nibbles, the channels interleaved 4 bytes at a time.
const STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107,
  118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060,
  1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132,
  7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];

function chunks(b) {
  const out = {};
  for (let o = 12; o + 8 <= b.length;) { const id = b.toString('latin1', o, o + 4), sz = b.readUInt32LE(o + 4); out[id] ??= b.subarray(o + 8, Math.min(b.length, o + 8 + sz)); o += 8 + sz + (sz & 1); }
  return out;
}

// returns the PCM WAV, or null when the file is not Xbox ADPCM
function xboxToPcm(b) {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return null;
  const c = chunks(b), fmt = c['fmt '], data = c.data;
  if (!fmt || !data || fmt.readUInt16LE(0) !== 0x69) return null;
  const ch = fmt.readUInt16LE(2), rate = fmt.readUInt32LE(4), block = 36 * ch, blocks = Math.floor(data.length / block);
  const pcm = Buffer.alloc(blocks * 64 * ch * 2);   // 64 samples a block: the header sample, then 63 of the 64 nibbles (as ffmpeg)
  for (let k = 0; k < blocks; k++) {
    const base = k * block, out = k * 64 * ch;
    for (let c2 = 0; c2 < ch; c2++) {
      let pred = data.readInt16LE(base + c2 * 4), idx = Math.min(88, data[base + c2 * 4 + 2]);
      pcm.writeInt16LE(pred, (out + c2) * 2);
      for (let n = 0; n < 63; n++) {
        const word = base + 4 * ch + (Math.floor(n / 8) * ch + c2) * 4;   // 8 nibbles per 4-byte word, channels take turns
        const byte = data[word + ((n % 8) >> 1)], nib = n & 1 ? byte >> 4 : byte & 15;
        const diff = ((2 * (nib & 7) + 1) * STEPS[idx]) >> 3;   // the rounding ffmpeg uses
        pred = Math.max(-32768, Math.min(32767, nib & 8 ? pred - diff : pred + diff));
        idx = Math.max(0, Math.min(88, idx + INDEX[nib & 7]));
        pcm.writeInt16LE(pred, (out + (n + 1) * ch + c2) * 2);
      }
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * ch * 2, 28);
  h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
module.exports = { xboxToPcm };

// self-check against ffmpeg: node xbox-adpcm.js <xbox.wav> <ffmpeg.exe>
if (require.main === module) {
  const fs = require('fs'), { spawnSync } = require('child_process');
  const src = fs.readFileSync(process.argv[2]), mine = xboxToPcm(src);
  const ff = spawnSync(process.argv[3], ['-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-c:a', 'pcm_s16le', 'pipe:1'], { input: src, maxBuffer: 1 << 28 }).stdout;
  const a = mine.subarray(44), n = Math.min(a.length, ff.length) / 2;
  let maxd = 0; for (let i = 0; i < n; i++) maxd = Math.max(maxd, Math.abs(a.readInt16LE(i * 2) - ff.readInt16LE(i * 2)));
  console.log(`mine ${a.length / 2} samples, ffmpeg ${ff.length / 2}, largest difference ${maxd}`);
  process.exitCode = maxd > 2 ? 1 : 0;
}
