# TEMPORARY, never merged: the crash report of the packaged game, on Windows, played by an ordinary user.
param([string]$Zip)
$ErrorActionPreference = "Continue"; $ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8
$here = $PSScriptRoot; $script:bad = 0
function Ok($yes, $what) { if ($yes) { "  OK $what" } else { $script:bad++; "  NOT SO $what" } }
New-Item -ItemType Directory C:\proof\got -Force | Out-Null; Expand-Archive $Zip C:\proof\game
"the build: $(Get-Content C:\proof\game\support\build.txt)"
$exe = (Get-ChildItem C:\proof\game -Filter *.exe)[0].FullName; $name = [IO.Path]::GetFileNameWithoutExtension($exe)
# a name with a letter of its own and a space
$user = "J" + [char]0xFC + "rgen Tester"
$pw = ConvertTo-SecureString ("Pr00f-" + [guid]::NewGuid().ToString("N").Substring(0, 12)) -AsPlainText -Force
New-LocalUser $user -Password $pw | Out-Null; Add-LocalGroupMember Users $user -ErrorAction SilentlyContinue
$cred = New-Object Management.Automation.PSCredential("$env:COMPUTERNAME\$user", $pw)
"@echo off`r`nset WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 --remote-allow-origins=*`r`nset RUST_BACKTRACE=1`r`ncd /d C:\proof\game`r`n`"$exe`" --rendering-method dummy > C:\proof\out-%1.txt 2> C:\proof\err-%1.txt`r`necho exit %ERRORLEVEL% > C:\proof\exit-%1.txt" | Set-Content C:\proof\go.cmd -Encoding Ascii
icacls C:\proof /grant "*S-1-5-32-545:(OI)(CI)F" /T /Q | Out-Null
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class W {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr OpenThread(uint a, bool i, uint t);
  [DllImport("kernel32.dll")] static extern uint SuspendThread(IntPtr t);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr t);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint p);
  [DllImport("kernel32.dll")] static extern IntPtr CreateRemoteThread(IntPtr p, IntPtr a, UIntPtr s, IntPtr start, IntPtr arg, uint f, out uint id);
  public class Win { public IntPtr H; public uint Pid; public uint Tid; public string Class; public string Title; }
  public static List<Win> Visible() { var o = new List<Win>(); EnumWindows((h, p) => { if (IsWindowVisible(h)) { uint pid; uint t = GetWindowThreadProcessId(h, out pid); var c = new StringBuilder(200); GetClassName(h, c, 200); var s = new StringBuilder(200); GetWindowText(h, s, 200); o.Add(new Win { H = h, Pid = pid, Tid = t, Class = c.ToString(), Title = s.ToString() }); } return true; }, IntPtr.Zero); return o; }
  public static bool Post(IntPtr h, uint m, int w) { return PostMessage(h, m, (IntPtr)w, IntPtr.Zero); }
  static IntPtr held;
  public static uint Hold(uint tid) { held = OpenThread(2, false, tid); return SuspendThread(held); }
  public static uint LetGo() { return ResumeThread(held); }
  public static bool Break(uint pid) { uint id; IntPtr p = OpenProcess(0x1FFFFF, false, pid); return CreateRemoteThread(p, IntPtr.Zero, UIntPtr.Zero, (IntPtr)0x10, IntPtr.Zero, 0, out id) != IntPtr.Zero; }
}
"@
function Games { @(Get-Process $name -ErrorAction SilentlyContinue | Sort-Object StartTime) }
$script:run = 0
function Start-Game($what) {
  $script:run++; $script:tag = "$($script:run)-$what"; $n = (Games).Count
  "  $(Get-Date -Format HH:mm:ss) the game is started ($($script:tag))"
  Start-Process -FilePath C:\proof\go.cmd -ArgumentList $script:tag -WorkingDirectory C:\proof -Credential $cred -LoadUserProfile | Out-Null
  foreach ($i in 1..60) { if ((Games).Count -gt $n) { break }; Start-Sleep -Milliseconds 500 }
  Start-Sleep 3
}
function Window-Of($p) { [W]::Visible() | Where-Object { $_.Pid -eq $p.Id -and $_.Class -like "Engine*" } | Select-Object -First 1 }
function Close-Game($p, $how) {
  $w = Window-Of $p
  if (-not $w) { Ok $false "the game's window was found"; [W]::Visible() | Where-Object { $_.Pid -eq $p.Id } | Format-Table | Out-String; $p | Stop-Process -Force; return }
  $posted = if ($how -eq "altf4") { [W]::Post($w.H, 0x112, 0xF060) } else { [W]::Post($w.H, 0x10, 0) }
  $gone = $p.WaitForExit(30000)
  Ok $gone "closed by $(if ($how -eq 'altf4') { 'SC_CLOSE, what Alt+F4 sends' } else { 'WM_CLOSE, the close button' }) (posted $posted, window '$($w.Title)')"
  if (-not $gone) { $p | Stop-Process -Force }
  Start-Sleep 2
}
function Kill-Game { Games | Stop-Process -Force; Start-Sleep 3; Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 2 }
function Home-Of { (Get-ChildItem C:\Users -Directory | Where-Object { $_.Name -like "*rgen Tester*" })[0].FullName }
function Data-Of { (Get-ChildItem "$(Home-Of)\AppData\Roaming\Godot\app_userdata" -Directory)[0].FullName }
function Zips { @(Get-ChildItem "$(Home-Of)\Desktop" -Filter "Broadway*crash*.zip" -ErrorAction SilentlyContinue) }
function Session-Files { @(Get-ChildItem "$(Data-Of)\crash" -File -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) ($($_.Length))" }) }
function Wait-Zip($n, $s) { foreach ($i in 1..$s) { if ((Zips).Count -ge $n) { Start-Sleep 1; return $true }; Start-Sleep 1 }; return $false }
function Page { node "$here\play.mjs" @args; if ($LASTEXITCODE) { $script:bad++ } }
function Clear-Zips($to) { New-Item -ItemType Directory "C:\proof\got\$to" -Force | Out-Null; Zips | Move-Item -Destination "C:\proof\got\$to" }
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Show-Zip($must) {
  foreach ($z in Zips) {
    "  ===== $($z.Name), $($z.Length) bytes"
    $a = [IO.Compression.ZipFile]::OpenRead($z.FullName); $all = @{}
    foreach ($e in $a.Entries) { $r = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8); $all[$e.FullName] = $r.ReadToEnd(); $r.Close(); "    $($e.FullName)  $($e.Length) bytes" }
    $a.Dispose()
    foreach ($k in $all.Keys | Sort-Object -Descending) {
      "  ----- $k"; $l = $all[$k] -split "`n"
      if ($k -like "*.log" -and $l.Count -gt 90) { $l | Select-Object -First 45; "  ... ($($l.Count - 90) lines) ..."; $l | Select-Object -Last 45 } else { $l }
      foreach ($no in "rgen Tester", "rgen", "Tester", "JRGENT", $env:COMPUTERNAME, "Users\", "Users/", "runneradmin", "S-1-5-21") { if ($all[$k].IndexOf($no, [StringComparison]::OrdinalIgnoreCase) -ge 0) { Ok $false "'$no' is not in $k" } }
    }
    "  searched every text for the user's name, this PC's name ($env:COMPUTERNAME) and Users\"
    foreach ($m in $must) { $f, $t = $m -split ":", 2; Ok ([bool]([string]$all[$f] -match $t)) "$f has: $t" }
  }
}
function End-Of($tag) { foreach ($f in "exit", "err") { $p = "C:\proof\$f-$tag.txt"; if (Test-Path $p) { "  ---- $f"; Get-Content $p -Encoding UTF8 -Tail 25 } } }

"`n######## (a) a clean end: the close button, then Alt+F4; nothing at the next start"
Start-Game "first"; Page ready town "months:1" "desk:market"
"  the user's own settings: $(Get-Content "C:\proof\out-$($script:tag).txt" -Encoding UTF8 -TotalCount 3)"
"  while it runs: $(Session-Files)"
$log = "$(Data-Of)\logs\godot.log"
$fs = [IO.File]::Open($log, "Open", "Read", "ReadWrite"); "  godot.log on the disk while the game runs: $($fs.Length) bytes"; Ok ($fs.Length -gt 200) "the log reaches the disk while the game runs"; $fs.Close()
Close-Game (Games)[0] "close"; End-Of $script:tag
Ok ((Session-Files).Count -eq 0) "nothing is left of the session: $(Session-Files)"
Start-Game "after-close"; Page ready "none:20"; Ok ((Zips).Count -eq 0) "no report on the Desktop"
Close-Game (Games)[0] "altf4"; End-Of $script:tag
Ok ((Session-Files).Count -eq 0) "nothing is left of the session: $(Session-Files)"

"`n######## (e) a second copy while the first runs"
Start-Game "one"; Page ready; $one = (Games)[0]
Start-Game "two"; Start-Sleep 20; "  running: $((Games).Count), their files: $(Session-Files)"
Ok ((Games).Count -eq 2) "two copies run"; Ok ((Zips).Count -eq 0) "no report on the Desktop"
$two = Games | Where-Object { $_.Id -ne $one.Id } | Select-Object -First 1
if ($two) { Close-Game $two "close" }; "  the first one's files stay: $(Session-Files)"
Close-Game $one "close"
Start-Game "after-two"; Page ready "none:15"; Ok ((Zips).Count -eq 0) "no report on the Desktop"

"`n######## (d) the game ended from outside with a town open; the next start"
Page town "months:2" "desk:leasing" act "desk:capital"; $t = Get-Date
"  $(Get-Date -Format HH:mm:ss) Stop-Process"; Kill-Game; End-Of $script:tag
"  left behind: $(Session-Files)"; Ok ((Zips).Count -eq 0) "no report before the next start"
Start-Game "after-kill"; $seen = @(); foreach ($i in 1..60) { $seen += [W]::Visible() | ForEach-Object { "$($_.Class): $((Get-Process -Id $_.Pid -ErrorAction SilentlyContinue).Name)" }; Start-Sleep -Milliseconds 100 }
"  windows seen while the report was made: $(($seen | Sort-Object -Unique) -join '; ')"
Ok (Wait-Zip 1 60) "one file on the Desktop"
Page ready "notice:40" "shot:d-notice" click "shot:d-clicked" close
"  after the button: $(([W]::Visible() | ForEach-Object { "$($_.Class) '$($_.Title)' $((Get-Process -Id $_.Pid -ErrorAction SilentlyContinue).Name)" }) -join '; ')"
Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | ForEach-Object { "  explorer: $($_.CommandLine)" }
Show-Zip @("report.txt:closed unexpectedly", "report.txt:Game build: [0-9a-f]{40}", "report.txt:hamlet", "report.txt:Run as administrator: no", "report.txt:Map number: 12345", "report.txt:the clock runs", "report.txt:Game month: [A-Z][a-z]{2} 200[0-2]", "report.txt:opened capital", "report.txt:(?m)^\d\d:\d\d:\d\d  (?!iface_act)\w+ \d{10}", "game.log:(?m)^\d\d:\d\d:\d\d MONTH ", "windows.txt:THE GRAPHICS DRIVER", "windows.txt:LiveKernelReports")
Clear-Zips "d"; Get-Process explorer -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -gt $t } | Stop-Process -Force -ErrorAction SilentlyContinue
Close-Game (Games)[0] "close"
Start-Game "after-report"; Page ready "none:15"; Ok ((Zips).Count -eq 0) "and only once: no second report"

"`n######## (b) the page's process killed with a town open, then crashed by itself"
Page town "months:1"; $id = (Games)[0].Id
$r = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match "type=renderer" }
"  $(Get-Date -Format HH:mm:ss) the page's processes stopped: $($r.ProcessId)"; $r | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Ok (Wait-Zip 1 90) "one file on the Desktop at once"; "  $(Get-Date -Format HH:mm:ss)"
Page "notice:60" "shot:b-notice"; Ok ((Games)[0].Id -eq $id) "the game goes on"
Show-Zip @("report.txt:the panels' page stopped", "report.txt:THE PANELS' PAGE STOPPED")
$first = (Zips)[0].Name; $made = (Zips)[0].LastWriteTime
Page crash; foreach ($i in 1..90) { if ((Zips).Count -gt 1 -or (Zips)[0].LastWriteTime -gt $made) { break }; Start-Sleep 1 }; Start-Sleep 5
Ok ((Zips).Count -eq 1 -and (Zips)[0].Name -eq $first -and (Zips)[0].LastWriteTime -gt $made) "the second death goes in the same file: $((Zips).Name)"
"  the web view's crash files: $((Get-ChildItem "$(Data-Of)\webview\EBWebView\Crashpad\reports" -ErrorAction SilentlyContinue).Name)"
Show-Zip @("panels crash files.txt:\.dmp")
Clear-Zips "b"; End-Of $script:tag; Close-Game (Games)[0] "close"
Start-Game "after-page"; Page ready "none:15"; Ok ((Zips).Count -eq 0) "closed as it should be after that: no report"

"`n######## (c) a real panic in the shipped engine"
Page town "months:1" panic "notice:60" "shot:c-notice"; Ok (Wait-Zip 1 60) "one file on the Desktop at once"
Page close "months:3"
Show-Zip @("report.txt:the game's engine failed", "report.txt:THE ENGINE FAILED[^\n]*\n\d\d:\d\d:\d\d [^\n]*""line"":[0-9]+,""message"":""[^""]+""", "report.txt:Game month: [A-Z][a-z]{2} 2000", "report.txt:broadway-and-wall/engine-rs/src/", "game.log:ENGINE PANIC: ")
Clear-Zips "c"; End-Of $script:tag; Close-Game (Games)[0] "close"

"`n######## (f) the game's main thread stands still: 12 s and on again, then 40 s and ended"
Start-Game "freeze"; Page ready town "months:1" "desk:market" "wait:62"
$g = (Games)[0]; $w = Window-Of $g
"  $(Get-Date -Format HH:mm:ss) held (thread $($w.Tid), was held $([W]::Hold($w.Tid)) times)"; Start-Sleep 12; "  $(Get-Date -Format HH:mm:ss) let go ($([W]::LetGo()))"; Start-Sleep 10
$froze = Get-Date; "  $(Get-Date -Format HH:mm:ss) held ($([W]::Hold($w.Tid)))"; Start-Sleep 40; "  $(Get-Date -Format HH:mm:ss) ended"; Kill-Game
Start-Game "after-freeze"; Ok (Wait-Zip 1 60) "one file on the Desktop"; Page ready "notice:40"
Show-Zip @("report.txt:THE PICTURE FROZE at \d\d:\d\d:\d\d and did not move again", "report.txt:the picture moves again after 1[1-4] s", "game.log:FREEZE no new picture since")
$a = [IO.Compression.ZipFile]::OpenRead((Zips)[0].FullName); $sr = New-Object IO.StreamReader(($a.Entries | Where-Object { $_.FullName -eq "report.txt" }).Open()); $txt = $sr.ReadToEnd(); $sr.Close(); $a.Dispose()
if ($txt -match "THE PICTURE FROZE at (\d\d:\d\d:\d\d)") { $said = [datetime]::ParseExact($Matches[1], "HH:mm:ss", $null); Ok ([math]::Abs(($said - $froze).TotalSeconds) -le 2) "it says $($Matches[1]); it was held at $($froze.ToString('HH:mm:ss'))" }
Clear-Zips "f"

"`n######## (g) the game's process breaks by itself (a thread started at a wrong address): Windows' own record of it"
Page ready town "months:1"; "  $(Get-Date -Format HH:mm:ss) broken: $([W]::Break((Games)[0].Id))"; foreach ($i in 1..40) { if (-not (Games).Count) { break }; Start-Sleep 1 }
Ok (-not (Games).Count) "the game is gone"; Kill-Game; End-Of $script:tag; Start-Sleep 5
Start-Game "after-break"; Ok (Wait-Zip 1 60) "one file on the Desktop"; Page ready "notice:40"
Show-Zip @("windows.txt:(?m)^\* .*Application Error 1000 .*in module .*at offset .*code ")
Clear-Zips "g"; Close-Game (Games)[0] "close"

"`n######## (h) the page's process killed, and the whole game the moment its file appears: still one file"
Start-Game "both"; Page ready town "months:1"
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match "type=renderer" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$end = (Get-Date).AddSeconds(90); while (-not (Zips).Count -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 10 }; Games | Stop-Process -Force; "  $(Get-Date -Format HH:mm:ss.fff) ended"
$z = (Zips)[0]; "  the file: $($z.Name), written $($z.LastWriteTime.ToString('HH:mm:ss.fff'))"; Kill-Game
$kept = Get-ChildItem "$(Data-Of)\crash" -Filter *.txt | Get-Content -Encoding UTF8 | Where-Object { $_ -match "^R " }; Ok ("$kept" -match [regex]::Escape($z.Name)) "its name is in the session's file: $kept"
Start-Game "after-both"; Page ready "notice:40"
Ok ((Zips).Count -eq 1 -and (Zips)[0].Name -eq $z.Name -and (Zips)[0].LastWriteTime -gt $z.LastWriteTime) "one file, the same one made again: $((Zips).Name)"
Show-Zip @("report.txt:closed unexpectedly", "report.txt:THE PANELS' PAGE STOPPED")
Clear-Zips "h"; Close-Game (Games)[0] "close"

"`n######## the logs kept, and Windows' own error records"
Get-ChildItem "$(Data-Of)\logs" | ForEach-Object { "  $($_.Name) $($_.Length)" }
Ok ((Get-ChildItem "$(Data-Of)\logs").Count -gt 6) "more than the usual five logs are kept"
Get-WinEvent -FilterHashtable @{ LogName = "Application"; ProviderName = "Application Error", "Windows Error Reporting"; StartTime = (Get-Date).AddHours(-2) } -ErrorAction SilentlyContinue | Select-Object -First 12 | ForEach-Object { "  $($_.TimeCreated) $($_.ProviderName) $($_.Id)"; ($_.Message -split "`n" | Select-Object -First 12 | ForEach-Object { "    $($_.Trim())" }) }
Get-ChildItem "$(Data-Of)\logs" | Copy-Item -Destination C:\proof\got; Copy-Item C:\proof\*.txt C:\proof\got; Copy-Item C:\proof\got got -Recurse
"`nNOT SO: $($script:bad)"
exit ([int]($script:bad -gt 0))
