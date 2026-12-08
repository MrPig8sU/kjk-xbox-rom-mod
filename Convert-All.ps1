<#
  ROM Mod: turns your own Xbox discs of KOTOR, KOTOR II and Jedi Academy into game folders kjk can play.
  Your disc images are only read, never changed. No game files come with this pack.

  Example:
    .\Convert-All.ps1 -Kotor1 "D:\Xbox\KOTOR.iso" -Kotor2 "D:\Xbox\KOTOR2.iso" -JediAcademy "D:\Xbox\JA.iso" `
                      -Out "D:\kjk-games" -Kjk "D:\kjk\kjk-v0.24.0-windows-x86_64"
#>
param(
  [string]$Kotor1,            # Xbox disc image of Star Wars: Knights of the Old Republic
  [string]$Kotor2,            # Xbox disc image of KOTOR II: The Sith Lords
  [string]$JediAcademy,       # Xbox disc image of Jedi Knight: Jedi Academy
  [string]$Out = (Join-Path $PSScriptRoot 'Converted Games'),
  [string]$FFmpeg,            # ffmpeg.exe; found on PATH or next to this script when left out
  [string]$Kjk,               # kjk's folder (where kjk.exe is): gets a .env pointing at the converted games
  [string]$KjkData            # where kjk keeps saves and its data store (default: <Out>\kjk-data)
)
$ErrorActionPreference = 'Stop'
$tools = Join-Path $PSScriptRoot 'tools'

function Say($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
$nodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
function Invoke-Step([string[]]$a) { & $nodeExe @a; if ($LASTEXITCODE) { throw "step failed: node $($a -join ' ')" } }

# --- checks ---
$nv = (& node --version 2>$null)
if (-not $nv -or [int]($nv -replace '^v(\d+).*', '$1') -lt 22) { throw 'Node.js 22 or newer is needed: https://nodejs.org (LTS)' }
if (-not $FFmpeg) {
  $FFmpeg = @((Join-Path $PSScriptRoot 'ffmpeg.exe'), (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $FFmpeg -or -not (Test-Path $FFmpeg)) { throw 'ffmpeg.exe was not found: put it next to this script or pass -FFmpeg <path>' }
if (-not ($Kotor1 -or $Kotor2 -or $JediAcademy)) { throw 'Give at least one disc image: -Kotor1, -Kotor2, -JediAcademy' }
foreach ($iso in @($Kotor1, $Kotor2, $JediAcademy) | Where-Object { $_ }) { if (-not (Test-Path $iso)) { throw "Not found: $iso" } }

New-Item -ItemType Directory -Force $Out | Out-Null
$work = Join-Path $Out '_work'
$env:TEMP = $work; $env:TMP = $work   # keep temporary files next to the output, not on C:
New-Item -ItemType Directory -Force $work | Out-Null

# --- KOTOR 1 and 2 ---
foreach ($g in @(@{ Iso = $Kotor1; Name = 'kotor1' }, @{ Iso = $Kotor2; Name = 'kotor2' })) {
  if (-not $g.Iso) { continue }
  Say "$($g.Name): copying the files off the disc"
  Invoke-Step @("$tools\xiso-extract.js", $g.Iso, "$work\$($g.Name)")
  Say "$($g.Name): converting (textures, levels, then voices and music: this part takes a while)"
  Invoke-Step @("$tools\kotor-convert.js", "$work\$($g.Name)", "$Out\$($g.Name)", $FFmpeg)
  Say "$($g.Name): checking every model reads"
  Invoke-Step @("$tools\check-mdl.js", "$Out\$($g.Name)")
}

# --- Jedi Academy ---
if ($JediAcademy) {
  Say 'Jedi Academy: copying the files off the disc'
  Invoke-Step @("$tools\xiso-extract.js", $JediAcademy, "$work\ja")
  Say 'Jedi Academy: unpacking the game archive'
  Invoke-Step @("$tools\gob-extract.js", "$work\ja\base\assets", "$work\ja-files")
  Say 'Jedi Academy: textures and the game archive'
  Invoke-Step @("$tools\ja-convert.js", "$work\ja-files", "$Out\ja", $FFmpeg)
  Say 'Jedi Academy: lightsaber and combat sounds'
  Invoke-Step @("$tools\ja-sounds.js", "$work\ja\base\soundbank", "$work\ja-files", "$tools\ja-sound-names.txt", "$Out\ja-stage", $FFmpeg, "$Out\ja\base\assets1.pk3")
  Remove-Item -Recurse -Force "$Out\ja-stage" -ErrorAction SilentlyContinue
}

Say 'Cleaning up the temporary copies'
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue

# --- point kjk at the games ---
if ($Kjk) {
  if (-not (Test-Path (Join-Path $Kjk 'kjk.exe'))) { throw "kjk.exe is not in $Kjk" }
  if (-not $KjkData) { $KjkData = Join-Path $Out 'kjk-data' }
  $lines = @()
  if (Test-Path "$Out\kotor1") { $lines += "KJK_KOTOR1=$Out\kotor1" }
  if (Test-Path "$Out\kotor2") { $lines += "KJK_KOTOR2=$Out\kotor2" }
  if (Test-Path "$Out\ja")     { $lines += "KJK_JA=$Out\ja" }
  $lines += "KJK_HOME=$KjkData\home", "KJK_STORE=$KjkData\store"
  Set-Content (Join-Path $Kjk '.env') -Encoding ascii -Value $lines
  Set-Content (Join-Path $Kjk 'Play kjk.bat') -Encoding ascii -Value @('@echo off', "set KJK_HOME=$KjkData\home", "set KJK_STORE=$KjkData\store", 'cd /d "%~dp0"', 'start "" kjk.exe %*')
  Copy-Item $FFmpeg (Join-Path $Kjk 'ffmpeg.exe') -Force   # kjk plays KOTOR 1's Xbox movies through ffmpeg
  # kjk keeps each game's voice lengths and templates in its store, tied to the files it imported them from:
  # after a (re)conversion they have to be imported again, or conversations play without voices.
  $env:KJK_HOME = "$KjkData\home"; $env:KJK_STORE = "$KjkData\store"
  New-Item -ItemType Directory -Force $KjkData | Out-Null
  $env:TEMP = $KjkData; $env:TMP = $KjkData   # the work folder used for TEMP is gone by now
  foreach ($g in @(@{ Dir = 'kotor1'; Id = 'k1'; Module = 'end_m01aa' }, @{ Dir = 'kotor2'; Id = 'tsl'; Module = '001ebo' })) {
    if (-not (Test-Path "$Out\$($g.Dir)")) { continue }
    Say "kjk: importing $($g.Dir)'s voices and templates (a few minutes)"
    Push-Location $Kjk; & (Join-Path $Kjk 'kjk.exe') import $g.Id --force --module $g.Module --mute --no-splash; Pop-Location
  }
  $probe = Join-Path (Split-Path $FFmpeg) 'ffprobe.exe'; if (Test-Path $probe) { Copy-Item $probe (Join-Path $Kjk 'ffprobe.exe') -Force }
  Say "kjk is set up. Start it with 'Play kjk.bat' in $Kjk"
}
Say "Done. Converted games are in $Out"
