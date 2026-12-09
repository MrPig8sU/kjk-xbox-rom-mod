# Easy start: asks for everything with normal Windows pick-a-file windows, then runs Convert-All.ps1.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()

function Show-Msg($text, $buttons = 'OK', $icon = 'Information') {
  [System.Windows.Forms.MessageBox]::Show($text, 'kjk Xbox ROM Mod', $buttons, $icon)
}
function Select-File($title, $filter) {
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = $title; $d.Filter = $filter
  if ($d.ShowDialog() -eq 'OK') { $d.FileName }
}
function Select-Folder($text) {
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = $text; $d.ShowNewFolderButton = $true
  if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }
}
function Stop-Setup($text) { Show-Msg $text 'OK' 'Warning' | Out-Null; exit 1 }

# 1. Node.js
$nv = $null; try { $nv = (& node --version) } catch {}
if (-not $nv -or [int]($nv -replace '^v(\d+).*', '$1') -lt 22) {
  if ((Show-Msg "Node.js 22 or newer is needed and wasn't found.`n`nOpen the download page now? Install the LTS version, then run Start.bat again." 'YesNo' 'Warning') -eq 'Yes') { Start-Process 'https://nodejs.org' }
  exit 1
}

# 2. ffmpeg (next to this script, on PATH, or picked by hand)
$ff = @((Join-Path $PSScriptRoot 'ffmpeg.exe'), (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $ff) {
  $a = Show-Msg "ffmpeg.exe wasn't found.`n`nYes = I have it, let me pick ffmpeg.exe`nNo = open the download page (get a Windows build, unzip it, ffmpeg.exe is in its bin folder)" 'YesNoCancel' 'Question'
  if ($a -eq 'No') { Start-Process 'https://www.gyan.dev/ffmpeg/builds/'; exit 1 }
  if ($a -ne 'Yes') { exit 1 }
  $ff = Select-File 'Pick ffmpeg.exe' 'ffmpeg.exe|ffmpeg.exe'
  if (-not $ff) { exit 1 }
}

# 3. The discs
$iso = 'Xbox disc images (*.iso)|*.iso|All files|*.*'
Show-Msg "Next, pick your three Xbox disc images (.iso), one at a time:`n`n1. Star Wars: Knights of the Old Republic`n2. KOTOR II: The Sith Lords`n3. Jedi Knight: Jedi Academy`n`nkjk needs all three." | Out-Null
$k1 = Select-File '1 of 3: pick your KOTOR (Xbox) disc image' $iso
$k2 = Select-File '2 of 3: pick your KOTOR II (Xbox) disc image' $iso
$ja = Select-File '3 of 3: pick your Jedi Academy (Xbox) disc image' $iso
if (-not ($k1 -and $k2 -and $ja)) { Stop-Setup 'All three disc images are needed. Run Start.bat again when you have them.' }

# 4. kjk
Show-Msg "Now pick kjk.exe (from kjk's download, unzipped).`n`nDon't have it yet? Get it from github.com/kjk-engine/kjk/releases" | Out-Null
$kjkExe = Select-File 'Pick kjk.exe' 'kjk.exe|kjk.exe'
if (-not $kjkExe) { Stop-Setup 'kjk.exe is needed. Run Start.bat again when you have it.' }

# 5. Where the converted games go
$out = Select-Folder 'Pick (or make) an EMPTY folder for the converted games. It needs about 35 GB free.'
if (-not $out) { exit 1 }
$free = (Get-PSDrive ([IO.Path]::GetPathRoot($out).Substring(0, 1))).Free
if ($free -lt 35GB -and (Show-Msg ("That drive has only {0:N0} GB free; about 35 GB is needed.`n`nTry anyway?" -f ($free / 1GB)) 'YesNo' 'Warning') -ne 'Yes') { exit 1 }

if ((Show-Msg "Ready. This takes 15 to 40 minutes. Leave the window open until it says Done.`n`nStart now?" 'YesNo') -ne 'Yes') { exit 1 }
& (Join-Path $PSScriptRoot 'Convert-All.ps1') -Kotor1 $k1 -Kotor2 $k2 -JediAcademy $ja -Out $out -FFmpeg $ff -Kjk (Split-Path $kjkExe)
