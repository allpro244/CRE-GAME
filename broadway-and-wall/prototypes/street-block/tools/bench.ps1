# THE PC BENCHMARK (owner, 2026-12-21: "only 1 bench mark I can click on and walk away from"). Benchmark.cmd runs this;
# BENCH.md says what it measures. One game plays every part (src/godot/bench.ts, --pcbench-cam=one). This starts it,
# samples Windows, makes the clicks, keeps the PC awake and the game in front, and stops a part that hangs. After a hang
# or a crash the game is started again for the parts that are left. The zip is written whatever happened.
# Always Great City / Metropolis, map seed 20261216, economy seed 777: other settings do not compare.
param(
  [string]$Exe = "",
  [string]$Town = "somewhere",                # the map: "somewhere" is the island every new game is cut from
  [string]$Second = "",                       # a second town after the first, in its own game: "id,size,build-out" ("" for none)
  [string]$Parts = "graphics,months,clicks,long"   # developers: only some of them
)
$ErrorActionPreference = "Stop"
# numbers written with a dot, whatever the PC's language (the samples are a CSV)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture
if (-not $Exe) { $Exe = Join-Path (Split-Path $PSScriptRoot) "Broadway and Wall.exe" }
$Exe = (Resolve-Path -LiteralPath $Exe).ProviderPath
$home0 = Split-Path $Exe

$titles = @{ start = "opening the city"; months = "three years of months"; graphics = "graphics, Low to Ultra"; clicks = "click delay"; long = "a long game"; tour = "a second, bigger town" }
$order = @("start", "graphics", "months", "clicks", "long")
if ($Second) { $order += "tour" }
# minutes before a part counts as hung; the page stops itself a little earlier (bench.ts ONE). 36 for all of them.
$limits = @{ start = 5; graphics = 14.5; months = 8.5; clicks = 11; long = 7.5; tour = 5.5 }
$deadline = (Get-Date).AddMinutes(36)
$results = [ordered]@{}    # part -> "ok", or why not
$retried = [ordered]@{}    # part -> why its first try failed, when the second was ok
$runs = New-Object System.Collections.ArrayList

$stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$dir = $null
foreach ($place in @($home0, [Environment]::GetFolderPath("Desktop"), $env:TEMP)) {
  try { $dir = Join-Path $place "bench-$stamp"; New-Item -ItemType Directory -Path $dir | Out-Null; break } catch { $dir = $null }
}
if (-not $dir) { Write-Host "Windows would not let the benchmark write anywhere." -ForegroundColor Red; exit 1 }

function Note([string]$text) { try { Add-Content -LiteralPath (Join-Path $dir "launcher.log") -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $text) -Encoding UTF8 } catch { } }
function Say([string]$text, [string]$color = "Gray") { Write-Host $text -ForegroundColor $color; Note $text }

$source = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class BwPc {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint f, UIntPtr e);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern void GetSystemTimePreciseAsFileTime(out long t);
  [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint m);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32.dll")] static extern bool GetConsoleMode(IntPtr h, out uint m);
  [DllImport("kernel32.dll")] static extern bool SetConsoleMode(IntPtr h, uint m);
  static double Now() { long t; GetSystemTimePreciseAsFileTime(out t); return (t - 116444736000000000L) / 10000.0; }
  static bool Ours(IntPtr h, uint game) { uint pid; GetWindowThreadProcessId(h, out pid); return pid == game; }
  static string Title(IntPtr h) {
    var s = new StringBuilder(80); GetWindowText(h, s, 80);
    return s.ToString().Replace(",", " ").Replace("\r", " ").Replace("\n", " ");
  }
  // Once, at the start. Pixels of the real screen, whatever Windows' scaling. No "has stopped working" box: a game that
  // crashed would sit behind it. No text selection in the launcher's window: a stray click there would stop it.
  public static void Setup() {
    SetProcessDPIAware();
    SetErrorMode(0x0001 | 0x0002);
    uint m; IntPtr h = GetStdHandle(-10);
    if (GetConsoleMode(h, out m)) SetConsoleMode(h, (m & ~0x0040u) | 0x0080u);
  }
  // Awake with the display on; the empty mouse move holds off a screen saver, which the first call does not.
  public static void Awake() { SetThreadExecutionState(0x80000000u | 1u | 2u); mouse_event(1, 0, 0, 0, UIntPtr.Zero); }
  public static void Rest() { SetThreadExecutionState(0x80000000u); }
  public static bool InFront(uint game) { return Ours(GetForegroundWindow(), game); }
  public static string FrontTitle() { return Title(GetForegroundWindow()); }
  // The game's window in front. Windows lets a program do this only after a key press of its own, hence the Ctrl.
  public static bool Front(uint game, IntPtr win) {
    for (int i = 0; i < 10; i++) {
      if (InFront(game)) return true;
      if (win == IntPtr.Zero) return false;
      if (IsIconic(win)) ShowWindow(win, 9);
      if (!SetForegroundWindow(win)) { keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); SetForegroundWindow(win); }
      Thread.Sleep(200);
    }
    return InFront(game);
  }
  // "down,up,ok" in unix ms, or ",,why not". It presses only while the game is the window in front AND the window under
  // that spot, so nothing else is ever clicked.
  public static string Click(uint game, IntPtr win, int x, int y, int wait) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    if (!Front(game, win)) return ",,the game is not in front (" + FrontTitle() + " is)";
    SetCursorPos(x, y);
    Thread.Sleep(80 + wait);
    P p; p.X = x; p.Y = y;
    if (!InFront(game)) return ",,the game is not in front (" + FrontTitle() + " is)";
    IntPtr over = GetAncestor(WindowFromPoint(p), 2);
    if (!Ours(over, game)) return ",,another window is there (" + Title(over) + ")";
    SetCursorPos(x, y);
    double down = Now(); mouse_event(2, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(50);
    double up = Now(); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    var c = System.Globalization.CultureInfo.InvariantCulture;
    return down.ToString("F1", c) + "," + up.ToString("F1", c) + ",ok";
  }
  // The game closed at its limit by a thread of its own: every call above waits for the game's window to answer, and one
  // that never does would hold the launcher for good.
  static int guarded; static long until; static Thread guard;
  static long Ticks() { return System.Diagnostics.Stopwatch.GetTimestamp() / System.Diagnostics.Stopwatch.Frequency; }
  public static volatile bool Closed;
  public static void Guard(int game, double seconds) {
    until = Ticks() + (long)seconds; guarded = game;
    if (game != 0 && guard == null) {
      guard = new Thread(() => { for (;;) { Thread.Sleep(500); int g = guarded; if (g != 0 && Ticks() > until) { guarded = 0; Closed = true; try { System.Diagnostics.Process.GetProcessById(g).Kill(); } catch { } } } });
      guard.IsBackground = true; guard.Start();
    }
  }
  // The whole PC's processor use since the last call, percent
  static long idle0, all0;
  public static double Cpu() {
    long i, k, u; if (!GetSystemTimes(out i, out k, out u)) return 0;
    double all = k + u - all0, idle = i - idle0; all0 = k + u; idle0 = i;
    return all > 0 ? Math.Max(0, 100 * (1 - idle / all)) : 0;
  }
}
"@

function Read-Json([string]$path) {
  # (caught between two saves: once more)
  foreach ($try in 1..5) {
    try { return (Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { Start-Sleep -Milliseconds 200 }
  }
  return $null
}

# One game, playing these parts. Returns the part it was in when it ended ("done" when it finished) and why it was stopped.
function Run-Game([string]$name, [string[]]$parts, [string[]]$map = @($Town, "giant", "metropolis")) {
  $json = Join-Path $dir "$name.json"; $log = Join-Path $dir "$name.log"
  $samples = Join-Path $dir "$name.samples.csv"; $csv = Join-Path $dir "$name.clicks.csv"
  "unix_ms,game_ws_mb,game_private_mb,game_cpu_pct,webview_ws_mb,webview_private_mb,webview_cpu_pct,webview_procs,gpu_util_pct,gpu_mem_mb,gpu_clock_mhz,gpu_power_w,sys_cpu_pct,part" | Set-Content -LiteralPath $samples
  "id,down_ms,up_ms,status" | Set-Content -LiteralPath $csv
  $launched = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $gameArgs = @("--gpu-profile", "--", "--pcbench", "--pcbench-cam=one", "--pcbench-parts=$($parts -join ',')", "--pcbench-town=$($map[0])", "--pcbench-size=$($map[1])", "--pcbench-dev=$($map[2])", "--pcbench-of=$($order.Count)",
    "--pcbench-seed=20261216", "--pcbench-runseed=777", "--pcbench-years=0", "--pcbench-launched=$launched", "--pcbench-out=`"$json`"")
  $p = Start-Process -FilePath $Exe -WorkingDirectory $home0 -ArgumentList $gameArgs -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru
  $null = $p.Handle   # (kept, so its exit code can be read)
  if ($pc) { [BwPc]::Closed = $false }
  $at = "launch"; $since = Get-Date; $why = ""; $win = [IntPtr]::Zero
  $now = Get-Date; $second = Get-Date; $sampleAt = Get-Date; $findAt = Get-Date; $lostAt = $null
  $wvIds = @(); $pageIds = @(); $pageMb = 0; $gone = 0; $setting = "unknown"; $last = @{}; $lastT = [DateTime]::UtcNow; $ncpu = [Environment]::ProcessorCount
  try {
    while (-not $p.HasExited) {
      Start-Sleep -Milliseconds 15
      if (((Get-Date) - $now).TotalSeconds -gt 10) { Note ("the launcher waited {0:N0} s for Windows" -f ((Get-Date) - $now).TotalSeconds) }
      $now = Get-Date
      # which part it is in
      if (Test-Path -LiteralPath "$json.part") {
        $new = $at
        try { $new = (Get-Content -LiteralPath "$json.part" -Raw).Trim(); Remove-Item -LiteralPath "$json.part" -Force } catch { }
        if ($new -and $new -ne $at) {
          # ("start" goes on from the launch: one limit for both)
          $at = $new
          if ($at -ne "start") { $since = $now; if ($titles[$at]) { Show-Part $at } }
        }
      }
      $limit = if ($at -eq "done") { 0.5 } elseif ($at -eq "launch") { $limits.start } else { $limits[$at] }
      if ($pc) { [BwPc]::Guard($p.Id, 60 * [math]::Min($limit - ($now - $since).TotalMinutes, ($deadline - $now).TotalMinutes) + 15) }
      if (($now - $since).TotalMinutes -gt $limit) { if ($at -ne "done") { $why = "stopped after $limit minutes: it hung, or was too slow" }; break }
      if ($now -gt $deadline -and $at -ne "done") { $why = "stopped: the benchmark's 36 minutes were up"; break }
      # a click the page asks for (id, x, y, wait, then the same spot as parts of the window)
      $ask = "$json.click"
      if ($pc -and (Test-Path -LiteralPath $ask)) {
        $want = @()
        try { $want = (Get-Content -LiteralPath $ask -Raw).Trim() -split " "; Remove-Item -LiteralPath $ask -Force } catch { continue }   # (still held by the game: on the next round)
        if ($want.Count -ge 4) {
          $p.Refresh()
          try { $did = [BwPc]::Click([uint32]$p.Id, $p.MainWindowHandle, [int]$want[1], [int]$want[2], [int]$want[3]) } catch { $did = ",,$($_.Exception.Message -replace '[,\r\n]', ' ')" }
          "$($want[0]),$did" | Add-Content -LiteralPath $csv
        }
        continue
      }
      # in front: a second or two for whatever took its place, then back
      if ($pc -and ($now - $second).TotalSeconds -ge 1) {
        $second = $now
        if ($win -eq [IntPtr]::Zero) { $p.Refresh(); $win = $p.MainWindowHandle }
        if ($win -ne [IntPtr]::Zero) {
          if ([BwPc]::InFront([uint32]$p.Id)) { $lostAt = $null }
          elseif (-not $lostAt) { $lostAt = $now; Note "not in front: '$([BwPc]::FrontTitle())' is" }
          elseif (($now - $lostAt).TotalSeconds -ge 2) { Note "bringing the game to the front: $([BwPc]::Front([uint32]$p.Id, $win))"; $lostAt = $null }
        }
      }
      if ($now -lt $sampleAt) { continue }
      $sampleAt = $now.AddSeconds(4)
      try {
        if ($pc) { [BwPc]::Awake() }
        # the game's own web view: the msedgewebview2 processes it started, and those they started, not another app's.
        # Looking for them is slow, reading them is not
        if ($now -ge $findAt) {
          $findAt = $now.AddSeconds($(if ($wvIds.Count) { 40 } else { 8 }))
          $all = @(Get-CimInstance -OperationTimeoutSec 10 Win32_Process -Filter "Name='msedgewebview2.exe'" | Select-Object ProcessId, ParentProcessId, CommandLine)
          $found = @($p.Id)
          foreach ($deep in 1..3) { $found += @($all | Where-Object { $found -contains $_.ParentProcessId -and $found -notcontains $_.ProcessId } | ForEach-Object { $_.ProcessId }) }
          $wvIds = @($found | Select-Object -Skip 1)
          $drawn = @($all | Where-Object { $wvIds -contains $_.ProcessId -and $_.CommandLine -match "--type=renderer" } | ForEach-Object { $_.ProcessId })
          if ($drawn.Count) {
            $pageIds = $drawn
            # whether the setting that keeps the page's memory down reached it (shell.gd sets it, WebView2 may drop it)
            if ($setting -eq "unknown") {
              $setting = if (@($all | Where-Object { $drawn -contains $_.ProcessId -and $_.CommandLine -match "no-compilation-cache" }).Count) { "on" } else { "off" }
              if ($setting -eq "off") { Say "  The game's panels run without their memory setting: they may run out of memory in the click part." "Yellow" }
            }
          }
        }
        $t = [DateTime]::UtcNow; $dt = ($t - $lastT).TotalSeconds; $lastT = $t
        $sum = @(0, 0, 0, 0, 0, 0); $wn = 0
        foreach ($id in @($p.Id) + $wvIds) {
          $x = Get-Process -Id $id -ErrorAction SilentlyContinue
          if (-not $x) { continue }
          $k = 3; if ($id -eq $p.Id) { $k = 0 } else { $wn++ }
          $cpu = $x.TotalProcessorTime.TotalSeconds
          $sum[$k] += $x.WorkingSet64 / 1MB; $sum[$k + 1] += $x.PrivateMemorySize64 / 1MB
          if ($last.ContainsKey($id) -and $dt -gt 0) { $sum[$k + 2] += ($cpu - $last[$id]) / $dt / $ncpu * 100 }
          $last[$id] = $cpu
        }
        # the page's own process: when it dies (out of memory, say) the game stays up and only waits
        $alive = @($pageIds | Where-Object { $last.ContainsKey($_) -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) })
        if ($alive.Count) { $gone = 0; $pageMb = [math]::Round($sum[4]) } elseif ($pageIds.Count) { $gone++; $findAt = $now }
        if ($gone -ge 3 -and $at -ne "done") { $why = "the game's page crashed (its web view last held $pageMb MB)"; break }
        $gpu = @("", "", "", "")
        if ($smi) { $q = @((& $smi --query-gpu=utilization.gpu,memory.used,clocks.gr,power.draw --format=csv,noheader,nounits | Select-Object -First 1) -split "," | ForEach-Object { $_.Trim() }); if ($q.Count -ge 4) { $gpu = $q[0..3] } }
        $sc = ""; if ($pc) { $sc = [math]::Round([BwPc]::Cpu(), 1) }
        $row = @([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) + @($sum[0..2] | ForEach-Object { [math]::Round($_, 1) }) + @($sum[3..5] | ForEach-Object { [math]::Round($_, 1) }) + @($wn) + $gpu + @($sc, $at)
        ($row -join ",") | Add-Content -LiteralPath $samples
      } catch { Note "a reading was missed: $_" }
    }
  } finally {
    if ($pc) { [BwPc]::Guard(0, 0); if ([BwPc]::Closed -and -not $why) { $why = "closed at its time limit: Windows had stopped answering for the game" } }
    if (-not $p.HasExited) {
      # with its web view
      try { & taskkill.exe /PID $p.Id /T /F 2>&1 | Out-Null } catch { }
      try { if (-not $p.HasExited) { $p.Kill() } } catch { }
      try { $null = $p.WaitForExit(10000) } catch { }
    }
  }
  # A game that closed by itself can leave its web view behind, holding the log open and in the way of the next game
  $end = (Get-Date).AddSeconds(5)
  foreach ($id in $wvIds) {
    do { $x = Get-Process -Id $id -ErrorAction SilentlyContinue; if (-not $x -or $x.Name -ne "msedgewebview2") { break }; Start-Sleep -Milliseconds 200 } while ((Get-Date) -lt $end)
    if ($x -and $x.Name -eq "msedgewebview2") { Note "closing a web view process the game left ($id)"; Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  }
  # (it may have ended between two looks)
  if (Test-Path -LiteralPath "$json.part") { try { $at = (Get-Content -LiteralPath "$json.part" -Raw).Trim() } catch { } }
  foreach ($x in "part", "part.tmp", "click", "click.tmp", "tmp") { Remove-Item -LiteralPath "$json.$x" -Force -ErrorAction SilentlyContinue }
  $code = $null; try { $code = $p.ExitCode } catch { }
  if (-not $why -and $at -ne "done") { $why = "the game closed or crashed (exit code $code)" }
  $null = $runs.Add([ordered]@{ name = $name; parts = $parts; launched_unix_ms = $launched; town = $map[0]; ended_in = $at; exit_code = $code; page_memory_setting = $setting; why = $why })
  return @{ at = $at; why = $why; json = $json }
}

function Show-Part([string]$part) {
  $n = [array]::IndexOf($order, $part) + 1; $after = $order.Count - $n
  $rest = if ($after) { "$after left after this" } else { "the last one" }
  Say "Part $n of $($order.Count): $($titles[$part]), $rest. You can walk away." "Cyan"
}

$pc = $false; $smi = $null
try {
  try { Add-Type -TypeDefinition $source; [BwPc]::Setup(); [BwPc]::Awake(); $null = [BwPc]::Cpu(); $pc = $true } catch { Note "No mouse, wake or window control on this PC: $_" }
  Say "Broadway & Wall benchmark: 5 parts, 40 minutes at most. You can walk away; leave the mouse and keyboard alone."

  # ---------------------------------------------------------------- this PC, and the build
  $sys = [ordered]@{ build = "unknown" }
  $look = [ordered]@{
    build = { (Get-Content -LiteralPath (Join-Path $PSScriptRoot "build.txt") -Raw).Trim() }
    cpu = { $c = Get-CimInstance -OperationTimeoutSec 10 Win32_Processor | Select-Object -First 1; "$($c.Name.Trim()), $($c.NumberOfCores) cores, $($c.NumberOfLogicalProcessors) threads, $($c.MaxClockSpeed) MHz" }
    ram_gb = { [math]::Round((Get-CimInstance -OperationTimeoutSec 10 Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1) }
    ram_sticks = { @(Get-CimInstance -OperationTimeoutSec 10 Win32_PhysicalMemory | ForEach-Object { "{0} GB {1} MT/s" -f [math]::Round($_.Capacity / 1GB), $_.Speed }) }
    gpus = { @(Get-CimInstance -OperationTimeoutSec 10 Win32_VideoController | ForEach-Object { "$($_.Name), driver $($_.DriverVersion), $($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution) @ $($_.CurrentRefreshRate) Hz" }) }
    os = { $o = Get-CimInstance -OperationTimeoutSec 10 Win32_OperatingSystem; "$($o.Caption) $($o.Version)" }
    power_plan = { (powercfg /getactivescheme) -join " " }
    disk = { @(Get-PhysicalDisk | ForEach-Object { "$($_.FriendlyName) $($_.MediaType) $([math]::Round($_.Size / 1GB)) GB" }) }
    webview2 = { (Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}").pv }
    nvidia = {
      $script:smi = (Get-Command nvidia-smi -ErrorAction SilentlyContinue).Source
      if (-not $script:smi) { "none" } else { (& $script:smi --query-gpu=name,driver_version,memory.total,pcie.link.gen.current,pcie.link.width.current,power.limit --format=csv,noheader) -join " " }
    }
    # (WebView2 ignores the game's own browser settings then, the one that keeps its memory down among them)
    run_as_administrator = { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
    game_already_open = { @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Exe)) -ErrorAction SilentlyContinue).Count }
  }
  foreach ($k in $look.Keys) { try { $sys[$k] = & $look[$k] } catch { Note "$k not read: $_" } }
  if ($sys.run_as_administrator) { Say "  Running as administrator: the game's panels then take far more memory, and the click part may be lost. A plain double-click on Benchmark.cmd avoids it." "Yellow" }
  $sys | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $dir "pc.json") -Encoding UTF8

  # ---------------------------------------------------------------- the parts
  $left = @($Parts -split ",")
  if (-not $pc) { $left = @($left | Where-Object { $_ -ne "clicks" }); $results["clicks"] = "this PC does not let the benchmark use the mouse" }
  $results["start"] = "never opened"
  $misses = 0
  Show-Part "start"
  while ($left.Count) {
    if ((Get-Date).AddMinutes(2) -gt $deadline) { foreach ($x in $left) { $results[$x] = "no time left for it" }; break }
    $r = Run-Game "run$($runs.Count + 1)" $left
    $page = (Read-Json $r.json).page
    $before = $left.Count
    foreach ($x in @($page.parts)) {
      if (-not $x -or $null -eq $x.secs) { continue }
      $said = if ($x.error) { "$($x.error)" } else { "ok" }
      # (the city opened again after a failure does not hide the first answer)
      if ($x.name -ne "start" -or $results["start"] -ne "ok") { $results[$x.name] = $said }
    }
    if ($r.why -and $left -contains $r.at -and -not $results[$r.at]) { $results[$r.at] = $r.why }
    $left = @($left | Where-Object { -not $results[$_] })
    if ($r.why) { Say "  $($titles[$(if ($r.at -eq 'launch') { 'start' } else { $r.at })]): $($r.why)" "Yellow" }
    if ($left.Count -eq $before) {
      $misses++
      if ($results["start"] -ne "ok") { $results["start"] = $(if ($r.why) { $r.why } elseif ($page.error) { "$($page.error)" } else { $results["start"] }) }
      if ($misses -ge 2) { foreach ($x in $left) { $results[$x] = "not reached: the game failed twice before it" }; break }
    }
    if ($left.Count) { Say "  Starting the game again for what is left: $(($left | ForEach-Object { $titles[$_] }) -join ', ')." }
  }
  # A part the game hung or died in gets one more try, in a game that has played nothing before it, when there is time
  foreach ($x in $order[1..3]) {
    $first = $results[$x]
    if (-not @($runs | Where-Object { $_.why -and $_.ended_in -eq $x -and $_.parts[0] -ne $x }).Count -or $results["start"] -ne "ok" -or (Get-Date).AddMinutes(5) -gt $deadline) { continue }
    Say "  Trying once more in a fresh game: $($titles[$x])."
    $r = Run-Game "run$($runs.Count + 1)" @($x)
    $again = @((Read-Json $r.json).page.parts | Where-Object { $_.name -eq $x -and $null -ne $_.secs })[0]
    if ($again -and -not $again.error) { $results[$x] = "ok"; $retried[$x] = $first }
    else { $results[$x] = "$first; again in a fresh game: $(if ($again) { $again.error } else { $r.why })" }
  }
  # The second town, last and in a game of its own, so nothing it does can touch what is already measured
  if ($Second) {
    if ((Get-Date).AddMinutes(8) -gt $deadline) { $results["tour"] = "left out: under 8 minutes were left" }
    else {
      Say "  Now $($titles["tour"]) ($($Second.Split(',')[0]))."
      $r = Run-Game "run$($runs.Count + 1)-second-town" @("tour") ($Second -split ",")
      $page = (Read-Json $r.json).page
      $did = @($page.parts | Where-Object { $_ -and $_.name -eq "tour" -and $null -ne $_.secs })[0]
      $opened = @($page.parts | Where-Object { $_ -and $_.name -eq "start" -and $_.error })[0]
      $results["tour"] = $(if ($did) { if ($did.error) { "$($did.error)" } else { "ok" } } elseif ($opened) { "$($opened.error)" } elseif ($r.why) { $r.why } else { "it left no results" })
    }
  }
} catch {
  $results["launcher"] = "$_"
  Note "$_ $($_.ScriptStackTrace)"
} finally {
  # ---------------------------------------------------------------- the zip, always
  if ($pc) { try { [BwPc]::Rest() } catch { } }
  $bad = @($results.Keys | Where-Object { $results[$_] -ne "ok" })
  try { [ordered]@{ parts = $results; first_try_failed = $retried; runs = $runs } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $dir "launcher.json") -Encoding UTF8 } catch { }
  foreach ($k in $bad) { Say "  Not complete: $(if ($titles[$k]) { $titles[$k] } else { $k }): $($results[$k])" "Yellow" }
  # File by file, and read even while something still writes to it: one that will not open never costs the others. The zip
  # has its name only once it is whole. What should be in it and is not is said here, in launcher.log and in the window.
  $zip = "$dir.zip"; $made = $false
  $lost = New-Object System.Collections.ArrayList
  function Pack($to, $file) {
    foreach ($try in 1..5) {
      $in = $null; $out = $null
      try {
        $in = New-Object IO.FileStream($file.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        $out = $to.CreateEntry($file.Name).Open()
        $in.CopyTo($out)
        return
      } catch { $err = "$_"; if ($out) { break }; Start-Sleep -Milliseconds 500 } finally { if ($out) { $out.Dispose() }; if ($in) { $in.Dispose() } }
    }
    $null = $lost.Add("$($file.Name) could not be read: $err")
  }
  try {
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $box = [IO.Compression.ZipFile]::Open("$zip.part", [IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach ($f in Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Name -ne "launcher.log" }) { Pack $box $f }
      $promised = @("pc.json", "launcher.json") + @($runs | ForEach-Object { $n = $_.name; ".json", ".log", ".samples.csv", ".clicks.csv" | ForEach-Object { "$n$_" } })
      foreach ($n in $promised) { if (-not (Test-Path -LiteralPath (Join-Path $dir $n))) { $null = $lost.Add("$n was never written") } }
      foreach ($r in $runs) { if (@(Get-Content -LiteralPath (Join-Path $dir "$($r.name).samples.csv") -ErrorAction SilentlyContinue).Count -lt 2) { $null = $lost.Add("$($r.name).samples.csv has no readings") } }
      foreach ($x in $lost) { Say "  Missing from the zip: $x" "Yellow" }
      Pack $box (Get-Item -LiteralPath (Join-Path $dir "launcher.log"))
    } finally { $box.Dispose() }
    Move-Item -LiteralPath "$zip.part" -Destination $zip -Force
    $made = $true
  } catch { Note "zip: $_"; Remove-Item -LiteralPath "$zip.part" -Force -ErrorAction SilentlyContinue }
  Write-Host ""
  if ($made) { Write-Host "DONE. Send this file back: $zip" -ForegroundColor Green }
  else { Write-Host "DONE, but Windows would not make the zip. Send this folder back: $dir" -ForegroundColor Yellow }
}
if ($bad.Count -or $lost.Count) { exit 1 }
exit 0
