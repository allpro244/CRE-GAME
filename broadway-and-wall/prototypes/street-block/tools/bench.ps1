# THE PC BENCHMARK, the whole set in one go (owner, 2026-12-16). Run it from the folder you unzipped the Windows
# build into (where GodotPanelsTest.exe is), in PowerShell:
#
#   powershell -ExecutionPolicy Bypass -File .\bench.ps1                 the full set (about 2-3 hours)
#   powershell -ExecutionPolicy Bypass -File .\bench.ps1 -Quick          a short check (about 30-40 minutes)
#
#   powershell -ExecutionPolicy Bypass -File .\bench.ps1 -Speed          months, years, skips and panels only (or double-click Speed.cmd)
#   powershell -ExecutionPolicy Bypass -File .\bench.ps1 -Short          a few minutes each of graphics and months (or double-click Short.cmd)
#   powershell -ExecutionPolicy Bypass -File .\bench.ps1 -Clicks         how long real mouse clicks take; it moves the mouse itself (or double-click Clicks.cmd)
#
# Leave the PC alone while it runs (no mouse over the game, nothing else heavy). It plays these games itself:
#   1. Great City / Metropolis, Rust on:   start-up, camera passes at every graphics quality, each system switched
#      off in turn, hero mode, then months, years, skips and panels in years 1, 10 and 20
#   2. Great City / Metropolis, Rust off (--ts-engine --ts-page): start-up, months and panels in years 1, 10 and 20
#   3. City / Young town (the baseline), Rust on: start-up, a short camera set, months and panels in year 1
# Meanwhile it records, every 2 seconds, the memory and CPU of the game and of its web view (msedgewebview2), and the
# graphics card's load (nvidia-smi, which comes with the NVIDIA driver). Nothing is installed.
# Everything lands in a folder bench-<date>, zipped as bench-<date>.zip: send that file back.
param(
  [switch]$Quick,
  [switch]$Graphics,
  [switch]$Speed,             # no camera passes: Graphics measures those
  [switch]$Short,             # stops each game once it has the first numbers
  [switch]$Clicks,            # real clicks on the panels, timed from the mouse to the picture
  [int]$Seed = 20261216,
  [string]$Exe = ".\GodotPanelsTest.exe",
  [string]$Only = ""          # run just one of: rust, ts, baseline
)
$ErrorActionPreference = "Stop"
# numbers written with a dot, whatever the PC's language (the samples are a CSV)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture
if (-not (Test-Path $Exe)) { Write-Host "GodotPanelsTest.exe is not here: run this from the game's folder." -ForegroundColor Red; exit 1 }
$stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$script:failed = $false
$dir = Join-Path (Get-Location) "bench-$stamp"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

# ---------------------------------------------------------------- this PC
$sys = [ordered]@{}
try {
  $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
  $sys.cpu = $cpu.Name; $sys.cores = $cpu.NumberOfCores; $sys.threads = $cpu.NumberOfLogicalProcessors; $sys.cpu_max_mhz = $cpu.MaxClockSpeed
  $cs = Get-CimInstance Win32_ComputerSystem
  $sys.ram_gb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
  $sys.ram_sticks = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { "{0} GB {1} MT/s" -f [math]::Round($_.Capacity / 1GB), $_.Speed })
  $sys.gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { [ordered]@{ name = $_.Name; driver = $_.DriverVersion; mode = "$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution) @ $($_.CurrentRefreshRate) Hz" } })
  $os = Get-CimInstance Win32_OperatingSystem
  $sys.os = "$($os.Caption) $($os.Version) build $($os.BuildNumber)"
  $sys.power_plan = (powercfg /getactivescheme) -join " "
  $sys.disk = @(Get-PhysicalDisk | ForEach-Object { "$($_.FriendlyName) $($_.MediaType) $([math]::Round($_.Size / 1GB)) GB" })
  $wv = Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
  $sys.webview2 = $wv.pv
} catch { $sys.error = "$_" }
$smi = (Get-Command nvidia-smi -ErrorAction SilentlyContinue).Source
if (-not $smi -and (Test-Path "C:\Windows\System32\nvidia-smi.exe")) { $smi = "C:\Windows\System32\nvidia-smi.exe" }
if ($smi) { $sys.nvidia = (& $smi --query-gpu=name,driver_version,memory.total,pcie.link.gen.current,pcie.link.width.current,power.limit --format=csv,noheader) -join " " }
$sys | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $dir "pc.json") -Encoding UTF8
Write-Host "This PC:" ($sys | ConvertTo-Json -Depth 4)

# ---------------------------------------------------------------- one run, sampled
# $enough (optional) reads the results saved so far and says when a short run can stop
function Run-Bench([string]$name, [string[]]$gameArgs, [int]$limitMin, [scriptblock]$enough = $null) {
  $gotEnough = $false; $readAt = $null
  $log = Join-Path $dir "$name.log"
  $json = Join-Path $dir "$name.json"
  $samples = Join-Path $dir "$name.samples.csv"
  $all = @("--", "--pcbench", "--pcbench-out=`"$json`"") + $gameArgs
  Write-Host ""
  Write-Host "== $name : $Exe $($all -join ' ')" -ForegroundColor Cyan
  Write-Host "   (leave the mouse off the game window; the run ends by itself, at most $limitMin min)"
  $p = Start-Process -FilePath $Exe -ArgumentList $all -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru
  "unix_ms,game_ws_mb,game_private_mb,game_cpu_pct,webview_ws_mb,webview_private_mb,webview_cpu_pct,webview_procs,gpu_util_pct,gpu_mem_mb,gpu_clock_mhz,gpu_power_w,sys_cpu_pct" | Set-Content $samples
  $ncpu = [Environment]::ProcessorCount
  $last = @{}; $lastT = [DateTime]::UtcNow
  $t0 = Get-Date
  while (-not $p.HasExited) {
    Start-Sleep -Seconds 2
    $now = [DateTime]::UtcNow; $dt = ($now - $lastT).TotalSeconds; $lastT = $now
    $g = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
    # the game's own web view: msedgewebview2 processes whose user data folder is Godot's (app_userdata\...\webview),
    # not another app's WebView2
    $wvs = @()
    try { $wvs = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match "app_userdata" }) } catch { }
    $cpuOf = {
      param($id, $total)
      $prev = $last[$id]; $last[$id] = $total
      if ($prev -ne $null -and $dt -gt 0) { return ($total - $prev) / $dt / $ncpu * 100 } else { return 0 }
    }
    $gws = 0; $gpriv = 0; $gcpu = 0
    if ($g) { $gws = $g.WorkingSet64 / 1MB; $gpriv = $g.PrivateMemorySize64 / 1MB; $gcpu = & $cpuOf $g.Id $g.TotalProcessorTime.TotalSeconds }
    $wws = 0; $wpriv = 0; $wcpu = 0; $wn = 0
    foreach ($w in $wvs) {
      $wp = Get-Process -Id $w.ProcessId -ErrorAction SilentlyContinue
      if (-not $wp) { continue }
      $wn++; $wws += $wp.WorkingSet64 / 1MB; $wpriv += $wp.PrivateMemorySize64 / 1MB
      $wcpu += & $cpuOf $wp.Id $wp.TotalProcessorTime.TotalSeconds
    }
    $gu = ""; $gm = ""; $gc = ""; $gp = ""
    if ($smi) {
      $q = @()
      try { $q = (& $smi --query-gpu=utilization.gpu,memory.used,clocks.gr,power.draw --format=csv,noheader,nounits) -split "," } catch { }
      if ($q.Count -ge 4) { $gu = $q[0].Trim(); $gm = $q[1].Trim(); $gc = $q[2].Trim(); $gp = $q[3].Trim() }
    }
    $sc = ""
    try { $sc = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average } catch { }
    $ms = [long]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $row = @($ms, [math]::Round($gws), [math]::Round($gpriv), [math]::Round($gcpu, 1), [math]::Round($wws), [math]::Round($wpriv), [math]::Round($wcpu, 1), $wn, $gu, $gm, $gc, $gp, $sc) -join ","
    $row | Add-Content $samples
    if ($enough -and (Test-Path -LiteralPath $json)) {
      $wrote = (Get-Item -LiteralPath $json).LastWriteTimeUtc
      if ($wrote -ne $readAt) {
        # a file caught half written fails to parse: it is read again on the next round
        try {
          $soFar = Get-Content -LiteralPath $json -Raw -Encoding UTF8 | ConvertFrom-Json
          if ($soFar) { $readAt = $wrote; $gotEnough = [bool](& $enough $soFar.page) }
        } catch { }
      }
      if ($gotEnough) {
        Write-Host "   enough measured: closing the game"
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; break
      }
    }
    if (((Get-Date) - $t0).TotalMinutes -gt $limitMin) {
      Write-Host "   $name ran past $limitMin min: stopping it (its numbers so far are in the log)" -ForegroundColor Yellow
      Stop-Process -Id $p.Id -Force; break
    }
    $tail = Get-Content $log -Tail 1 -ErrorAction SilentlyContinue
    if ($tail) { Write-Host ("   {0,5:N0} s  {1}" -f ((Get-Date) - $t0).TotalSeconds, ($tail.Substring(0, [Math]::Min(110, $tail.Length)))) }
  }
  try {
    $result = Get-Content -LiteralPath $json -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($result.page.error) { throw $result.page.error }
    if ((-not $result.finished -and -not $gotEnough) -or -not $result.page.startup -or $result.page.startup.load_error) {
      throw "Incomplete startup or interrupted run. See $log"
    }
    if ($result.cfg.cam -ne "none" -and -not $result.page.camera.Count) { throw "No camera passes were recorded." }
    if ($Speed -and @($result.page.checkpoints).Count -lt 2) { throw "Only $(@($result.page.checkpoints).Count) of 2 checkpoints completed." }
    if ($Graphics) {
      if ($result.page.camera.Count -lt 24) { throw "Only $($result.page.camera.Count) camera passes completed." }
      Write-Host "   $($result.page.camera.Count) of 36 camera passes saved."
    }
    Write-Host "   saved $json" -ForegroundColor Green
  } catch {
    $script:failed = $true
    Write-Warning "Benchmark failed: $_"
  }
}

# ---------------------------------------------------------------- the click test
# The page asks for a click by a file (benchClicks.ts, bench.gd); this moves the mouse there, presses it and notes when.
# It presses only while the game is the window in front AND the window under that spot, so nothing else is ever clicked.
function Run-Clicks([string]$name, [string[]]$gameArgs, [int]$limitMin) {
  $log = Join-Path $dir "$name.log"
  $json = Join-Path $dir "$name.json"
  if (-not ("BwMouse" -as [type])) {
    try { Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class BwMouse {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint f, UIntPtr e);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern void GetSystemTimePreciseAsFileTime(out long t);
  static double Now() { long t; GetSystemTimePreciseAsFileTime(out t); return (t - 116444736000000000L) / 10000.0; }
  static bool Ours(IntPtr h, uint game) { uint pid; GetWindowThreadProcessId(h, out pid); return pid == game; }
  static string Title(IntPtr h) {
    var s = new System.Text.StringBuilder(80); GetWindowText(h, s, 80);
    return s.ToString().Replace(",", " ").Replace("\r", " ").Replace("\n", " ");
  }
  // Pixels of the real screen, whatever Windows' scaling: this process, and (where Windows has it) this very call,
  // since PowerShell may already have settled the process on scaled ones.
  static void RealPixels() { SetProcessDPIAware(); try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { } }
  // The game's window in front. Windows lets a program do this only after a key press of its own, hence the Ctrl.
  static bool Front(uint game, IntPtr win) {
    for (int i = 0; i < 4; i++) {
      if (Ours(GetForegroundWindow(), game)) return true;
      if (win == IntPtr.Zero) return false;
      if (IsIconic(win)) ShowWindow(win, 9);
      if (!SetForegroundWindow(win)) { keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); SetForegroundWindow(win); }
      Thread.Sleep(120);
    }
    return Ours(GetForegroundWindow(), game);
  }
  // "down,up,ok" in unix ms, or ",,why not"
  public static string Click(uint game, IntPtr win, int x, int y, int wait) {
    RealPixels();
    if (!Front(game, win)) return ",,the game is not in front (" + Title(GetForegroundWindow()) + " is)";
    SetCursorPos(x, y);
    Thread.Sleep(80 + wait);
    P p; p.X = x; p.Y = y;
    if (!Ours(GetForegroundWindow(), game)) return ",,the game is not in front (" + Title(GetForegroundWindow()) + " is)";
    IntPtr over = GetAncestor(WindowFromPoint(p), 2);
    if (!Ours(over, game)) return ",,another window is there (" + Title(over) + ")";
    SetCursorPos(x, y);
    double down = Now(); mouse_event(2, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(50);
    double up = Now(); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    var c = System.Globalization.CultureInfo.InvariantCulture;
    return down.ToString("F1", c) + "," + up.ToString("F1", c) + ",ok";
  }
}
"@
    } catch {
      # (some PCs forbid it by policy: the zip then says so)
      "This PC would not let the test use the mouse: $_" | Set-Content $log
      Write-Warning "This PC would not let the test use the mouse: $_"
      $script:failed = $true
      return
    }
  }
  $ask = "$json.click"
  $csv = Join-Path $dir "$name.clicks.csv"
  "id,down_ms,up_ms,status" | Set-Content $csv
  $all = @("--", "--pcbench", "--pcbench-out=`"$json`"") + $gameArgs
  Write-Host ""
  Write-Host "== $name : it moves and clicks the mouse itself. HANDS OFF the mouse and keyboard until DONE (at most $limitMin min)" -ForegroundColor Cyan
  $p = Start-Process -FilePath $Exe -ArgumentList $all -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru
  $t0 = Get-Date; $done = 0
  while (-not $p.HasExited) {
    Start-Sleep -Milliseconds 15
    if (((Get-Date) - $t0).TotalMinutes -gt $limitMin) {
      Write-Host "   $name ran past $limitMin min: stopping it" -ForegroundColor Yellow
      Stop-Process -Id $p.Id -Force; break
    }
    if (-not (Test-Path -LiteralPath $ask)) { continue }
    try {
      $want = (Get-Content -LiteralPath $ask -Raw).Trim() -split " "
      Remove-Item -LiteralPath $ask -Force
    } catch { continue }   # still held by the game: read on the next round
    if ($want.Count -lt 4) { continue }   # (id, x, y, wait, then the same spot as parts of the window)
    $p.Refresh()                          # the game's window, which is not there yet when the game starts
    try { $did = [BwMouse]::Click([uint32]$p.Id, $p.MainWindowHandle, [int]$want[1], [int]$want[2], [int]$want[3]) } catch { $did = ",,$($_.Exception.Message -replace '[,\r\n]', ' ')" }
    "$($want[0]),$did" | Add-Content $csv
    $done++
    if ($done % 10 -eq 0) { Write-Host "   $done clicks" }
  }
  try {
    $result = Get-Content -LiteralPath $json -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($result.page.error) { throw $result.page.error }
    $rows = @($result.page.clicks)
    $ok = @($rows | Where-Object { $_.done }).Count
    $not = @($rows | Where-Object { -not $_.done })
    if ($not.Count) {
      Write-Host "   $($not.Count) did not finish:" -ForegroundColor Yellow
      $not | ForEach-Object { Write-Host "     $($_.state): $($_.kind) $($_.name): $($_.note)" }
    }
    if (-not $result.finished -or $ok -lt 20) { throw "Interrupted, or too few clicks answered ($ok). See $log" }
    Write-Host "   $ok clicks answered. Saved $json" -ForegroundColor Green
  } catch {
    $script:failed = $true
    Write-Warning "Benchmark failed: $_"
  }
}

$size = "--pcbench-seed=$Seed"
if ($Graphics) {
  Run-Bench "great-metropolis-rust" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=graphics", "--pcbench-secs=13", "--pcbench-years=0") 15
} elseif ($Clicks) {
  Run-Clicks "clicks" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=clicks", "--pcbench-years=0") 20
} elseif ($Short) {
  # Four camera passes at High and at Ultra, then three single months and a year. No panels, skip or later years.
  Run-Bench "short-graphics" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=quick", "--pcbench-q=high,ultra", "--pcbench-secs=15", "--pcbench-years=0") 8 {
    param($page) @($page.camera | Where-Object { $_.godot }).Count -ge 8
  }
  Run-Bench "short-speed" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=none", "--pcbench-years=1") 8 {
    param($page) @($page.checkpoints | ForEach-Object { $_.months } | Where-Object { $_.kind -eq "1yr" }).Count -ge 1
  }
} elseif ($Speed) {
  # The year 1 checkpoint plays up to 51 months, so year 5 follows with little or no filler between them
  Run-Bench "great-metropolis-speed" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=none", "--pcbench-years=1,5") 30
} elseif ($Quick) {
  if (-not $Only -or $Only -eq "rust") { Run-Bench "great-metropolis-rust" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=quick", "--pcbench-years=1,10") 120 }
  if (-not $Only -or $Only -eq "ts") { Run-Bench "great-metropolis-ts" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=none", "--pcbench-years=1,10", "--ts-engine", "--ts-page") 120 }
  if (-not $Only -or $Only -eq "baseline") { Run-Bench "city-young-rust" @($size, "--pcbench-size=city", "--pcbench-dev=village", "--pcbench-cam=quick", "--pcbench-years=1") 40 }
} else {
  if (-not $Only -or $Only -eq "rust") { Run-Bench "great-metropolis-rust" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=full", "--pcbench-years=1,10,20") 240 }
  if (-not $Only -or $Only -eq "ts") { Run-Bench "great-metropolis-ts" @($size, "--pcbench-size=giant", "--pcbench-dev=metropolis", "--pcbench-cam=none", "--pcbench-years=1,10,20", "--ts-engine", "--ts-page") 240 }
  if (-not $Only -or $Only -eq "baseline") { Run-Bench "city-young-rust" @($size, "--pcbench-size=city", "--pcbench-dev=village", "--pcbench-cam=quick", "--pcbench-years=1") 60 }
}

$zip = "$dir.zip"
Compress-Archive -Path "$dir\*" -DestinationPath $zip -Force
Write-Host ""
if ($script:failed) {
  Write-Host "INCOMPLETE. Send this diagnostic zip back: $zip" -ForegroundColor Yellow
  exit 1
}
Write-Host "DONE. Send this file back: $zip" -ForegroundColor Green
