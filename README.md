# kjk Xbox ROM Mod

Play [kjk](https://github.com/kjk-engine/kjk) with the **original Xbox** versions of
*Star Wars: Knights of the Old Republic*, *KOTOR II: The Sith Lords* and
*Jedi Knight: Jedi Academy*, instead of the Steam/GOG PC versions.

kjk only accepts PC installs. This project is a set of converters (Node.js, no
dependencies) that turn your own Xbox disc images (`.iso`) into folders laid out like
the PC games, so kjk can read them. kjk itself is not modified.

* **It contains no game files.** You convert the discs you own. The disc images are only read.
* **Status: partly working, and handed off.** I'm stopping here and leaving it for anyone who
  wants to carry on. Everything I learned about the Xbox formats is written down below, so
  nobody has to dig it out again.

Tested with kjk **v0.24.0** and the USA discs only.

## How far it got

**Working (checked):**

* All three discs extract and convert. kjk finds all three installs (`kjk games`).
* `kjk import k1` passes 4 of 4 checks. `kjk modules k1` / `kjk modules tsl` turn every level into the module IR.
* KOTOR 1 starts a new game. Character creation works, and the Endar Spire loads and draws: rooms, the player's head and body, the HUD.
* Trask's conversation plays with voice and lip-sync.
* Sound effects, music and voices play.
* Every model in both KOTOR games (7,033 and 7,044) reads back without errors, read the way kjk's model reader reads it (`tools/check-mdl.js`).
* Jedi Academy: Kyle (`models/players/kyle/model.glm`) loads and animates in `kjk view`, and the player body is built from it. `kjk sabers` reads the hilts.

**Not checked:** a play-through past the Endar Spire opening, KOTOR II in a real session, lightsaber combat feel, and any other region's discs.

## How to install (Windows)

### Before you start, get these 4 things

1. **Your three Xbox disc images (`.iso`)**: *Knights of the Old Republic*, *KOTOR II: The Sith Lords*
   and *Jedi Academy*. kjk needs all three: KOTOR for the worlds and story, Jedi Academy for the
   lightsaber combat.
2. **Node.js**: download the **LTS** version from <https://nodejs.org> and install it (just click Next).
3. **ffmpeg**: from <https://www.gyan.dev/ffmpeg/builds/>, download **ffmpeg-release-essentials.zip**
   and unzip it. `ffmpeg.exe` and `ffprobe.exe` are in its `bin` folder.
4. **kjk v0.24.0**: from <https://github.com/kjk-engine/kjk/releases>, download the Windows zip and
   unzip it anywhere.

You also need about **35 GB free** on the drive the games will go to (about 20 GB once it's finished).

### Install

1. At the top of this page, click the green **Code** button, then **Download ZIP**. Unzip it anywhere.
2. Copy `ffmpeg.exe` and `ffprobe.exe` (from ffmpeg's `bin` folder) into the unzipped folder, next to
   `Start.bat`. *(If you skip this, Start.bat asks you where ffmpeg.exe is.)*
3. Double-click **`Start.bat`**. If Windows shows "Windows protected your PC", click
   **More info → Run anyway**.
4. Pick each file when it asks:
   * your KOTOR, KOTOR II and Jedi Academy disc images;
   * `kjk.exe`;
   * an empty folder for the converted games.
5. Click **Yes** to start, then wait **15–40 minutes**. Leave the black window open until it says
   **Done**. If it stops part way, run Start.bat again; finished parts are kept.
6. **Play:** double-click **`Play kjk.bat`** in kjk's folder. Use it every time instead of `kjk.exe`.

### For advanced users

`Start.bat` just runs `Convert-All.ps1`, which you can also run directly:

```powershell
powershell -ExecutionPolicy Bypass -File .\Convert-All.ps1 -Kotor1 "D:\Xbox\KOTOR.iso" -Kotor2 "D:\Xbox\KOTOR2.iso" -JediAcademy "D:\Xbox\JA.iso" -Out "D:\kjk-games" -Kjk "D:\kjk\kjk-v0.24.0-windows-x86_64"
```

[`HOW TO INSTALL.txt`](HOW%20TO%20INSTALL.txt) also lists everything the converter changes.

## Known bugs and open problems

1. **Controller not detected (on the author's PC, possibly local).** kjk never logged
   `pad connected`. Windows.Gaming.Input listed **0** controllers while a DualSense was
   plugged in over USB, and no Xbox pad reached it either. This looks like a Windows/driver
   problem on that machine, not kjk's. A workaround (DS4Windows, which presents a virtual
   Xbox 360 pad) was set up but **not tested**.
2. **Some textures look missing (reported, not pinned down).** In play, the tester saw what
   looked like missing textures. kjk's own scene report says `0 missing`, and the Endar Spire
   and main menu render fully in headless screenshots. It hasn't been narrowed down to an
   object yet. A kjk F12 report from where it shows would settle it.
3. **No `swpc_tex_gui.erf`.** The Xbox disc has no PC GUI texture pack, so kjk warns that
   `texturepacks/swpc_tex_gui.erf is missing`. Menus and HUD looked right, but some GUI art
   may fall back to stand-ins. One fix would be to build the pack from the Xbox GUI textures.
4. **Character textures are low resolution.** Xbox character, head and armour textures are
   256×256 (DXT). They convert correctly but look soft. An optional upscale step would help.
5. **The Xbox talk table has controller prompts.** Lines like
   `"Who are you? [Press <abutton> to select highlighted response.]"` come from the Xbox
   `dialog.tlk`. They could be stripped or mapped.
6. **Missing sounds.** `pl_plastsm_lock` doesn't exist on the Xbox disc. Jedi Academy's sounds
   are recovered by name hashing (see below): 1,419 named; the rest of the bank stays unnamed.
   JA's own story dialogue is not extracted (kjk doesn't use it).
7. **The Jedi Academy skeleton is the Xbox one.** The Xbox `_humanoid.gla` has 35 bones and
   scale 0.64. Every bone kjk names by hand exists, but how this affects kjk's retargeting and
   combat poses compared with the PC skeleton is **untested**.
8. **Two Xbox GLM vertex fields are dropped:** an int16 that is always 21, and 4 bytes that
   look like a packed tangent. kjk doesn't use either. `_humanoid.glm` shows 12 vertices whose
   normal or UV lands slightly out of range after conversion (`tools/glm-xbox.js` self-check).
9. **Reconverting needs a re-import.** kjk keeps voice lengths and templates in its store,
   keyed to the install's fingerprint. After a reconversion the store is stale and
   conversations play **silently** until `kjk import k1 --force` / `kjk import tsl --force`.
   The script does this when `-Kjk` is given.
10. **KOTOR 1 movies stay `.xmv`** (renamed `.bik`). kjk hands non-Bink movies to ffmpeg,
    which therefore has to sit beside `kjk.exe`.

## Xbox format notes (for whoever picks this up)

All offsets are little-endian unless noted.

### Discs

XDVDFS: the volume descriptor is at 0x10000 (`MICROSOFT*XBOX*MEDIA`), and directories are
binary trees of entries. Done in `tools/xiso-extract.js`.

### KOTOR 1 / II: archives and layout

* The folders are `dataxbox/`, `rimsxbox/` and `Modules/`. KEY/BIF, ERF/MOD and RIM are the same formats as on PC.
* Each level is split in two. `modules/<m>.rim` + `<m>_s.rim` is the PC part. `rimsxbox/<m>_a.rim` holds the area models and `rimsxbox/<m>_adx.rim` holds their MDX and textures. Both get folded into `<m>_s.rim`.
* An MDL and its MDX can sit in different archives (for example `mainmenu.rim` + `mainmenudx.rim`). A level may also carry an MDL whose MDX exists only in the BIFs.
* The voice folder is `streamwaves` on K1 and `streamvoice` on K2; kjk tells the games apart by this. Voices, music and streamed sounds are WMA or Xbox ADPCM and get converted to PCM WAV.

### KOTOR textures (TXB, res type 3006)

The header and DXT data are the same as TPC (3007), so they are retyped. Only encoding `0x0C` is different: it is swizzled BGRA. Unswizzle it by interleaving the x and y bits, x first, swap BGRA to RGBA, and write it as encoding 4.

### KOTOR models (MDL/MDX)

The geometry header's first word marks an Xbox model: `4254992` (K1) or `4285872` (K2). The mesh header is 332 bytes on K1 and 340 on K2, as on PC. Three node parts differ:

| Part | Xbox | PC |
|---|---|---|
| Skin header | 96 bytes: the first 12 bytes are only 8 | 100 bytes |
| Skin bone map | int16[] | float[] |
| MDX bone ids | 4 × int16 per vertex | 4 × float (stride grows by 8) |
| Dangly header | 24 bytes: count, count, displacement, tightness, period, positions offset. The constraints follow the header directly | 28 bytes: constraints offset first |
| AABB (walkmesh) | no tree pointer; the tree starts right after the mesh header | 4-byte pointer to the tree |

`tools/xbox-mdl.js` copies each affected node to the end of the MDL with the PC header and repoints its parent's child slot. Every other offset in the file stays valid. Skin vertices are copied to the end of the MDX with float bone ids.

### KOTOR sounds inside archives (WAV, res type 4)

Format `0x69` (Xbox ADPCM) is IMA ADPCM in 36-byte blocks per channel. Each block is a 4-byte header (first sample, step index, pad) followed by 32 bytes of nibbles, with the channels interleaved 4 bytes at a time.

To decode it to 64 samples a block: output the header sample, then the first 63 nibbles, using `diff = ((2*n+1)*step) >> 3`. This matches ffmpeg bit for bit (`tools/xbox-adpcm.js`).

### Jedi Academy archive (`base/assets.gob` + `assets.gfc`)

**GFC (big-endian):**
* magic `0x8008`, archive size, block count, file count;
* block table `{size, offset, next}` (12 bytes each);
* block CRCs (4 bytes each);
* file table `{hash, size, first block}` (12 bytes each);
* extended table `{name[96], crc, time}` (104 bytes each).

**GOB:** each block is `"STBL"`, then the codec byte `'z'`, then zlib data, then `"ENBL"`.

Done in `tools/gob-extract.js`: 10,293 files, none failed.

### Jedi Academy sounds (`base/soundbank/sound.bnk` + `sound.tbl`)

`sound.bnk` is RIFF WAVs (Xbox ADPCM) laid end to end. `sound.tbl` has 13-byte entries `{crc32, offset, size, flag}`. The key is crc32 of the lowercased `d:\base\<path>.wxb`.

Names are recovered by hashing every sound path mentioned in the game's files (and numbered variants). `tools/ja-sound-names.txt` holds the 1,419 names that matched.

### Jedi Academy models (GLM v6)

Everything matches PC except the vertices:

* **Xbox vertex, 24 bytes:**
  * normal: 3 × u8, `(b-128)/127`, plus a pad byte;
  * position: 3 × int16, divided by 64;
  * an int16 (always 21);
  * 4 bytes (a tangent?);
  * the PC weight word and the 4 low weight bytes, unchanged.
* **Xbox texture coordinates:** 2 × int16, divided by 16384, after the vertices.
* **PC layout:** 32-byte vertices (normal 3f, position 3f, weight word, 4 bytes), then 2-float texture coordinates.

The ÷64 scale checks out against the skeleton: the head top is at z 67, over the cranium bone at 59.6, and the hands are at ±21, over the hand bones at ±19. Textures are DDS (DXT1/5) and become PNG.

## Files

| File | What it does |
|---|---|
| `Start.bat` / `Start.ps1` | Easy start: asks for each file in a window, then runs `Convert-All.ps1` |
| `Convert-All.ps1` | Runs every step |
| `tools/xiso-extract.js` | Copies the files off an Xbox disc image |
| `tools/odyssey.js` | Reads and writes KEY/BIF, ERF/MOD, RIM |
| `tools/kotor-convert.js` | KOTOR 1 / II: Xbox layout → PC layout |
| `tools/xbox-mdl.js` | Xbox model parts (skin, dangly, walkmesh) → PC |
| `tools/xbox-adpcm.js` | Xbox ADPCM → PCM WAV |
| `tools/check-mdl.js` | Reads every model back the way kjk does and lists failures |
| `tools/gob-extract.js` | Unpacks Jedi Academy's GOB/GFC |
| `tools/glm-xbox.js` | Jedi Academy Xbox GLM → PC GLM |
| `tools/ja-convert.js` | Jedi Academy textures → PNG, then packs `assets0.pk3` |
| `tools/ja-sounds.js` | Jedi Academy sounds out of the Xbox sound bank (`assets1.pk3`) |
| `tools/zip.js` | Writes the `.pk3` (zip) archives |

Most self-checks run as `node tools/<file>.js <input>`; see each file's header.

## Credits and licence

Format knowledge for the KOTOR Xbox skin layout came from reading
[xoreos](https://github.com/xoreos/xoreos), and the GOB/GFC layout from Jedi Academy's
released source. No code was copied from either. This project is MIT-licensed (see `LICENSE`).
Star Wars, KOTOR and Jedi Academy belong to their owners. Use only discs you own.
